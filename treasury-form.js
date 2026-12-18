import { supabase, SCREENSHOT_BUCKET } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";

const ctx = await initSession({
  allowedRoles: ["owner", "accounting"],
  pageTitle: "تسجيل حركة مالية",
});

let projectsList = [];

if (ctx) {
  await loadLinks();
  toggleLinkFields();
  document.getElementById("txCategory")?.addEventListener("change", toggleLinkFields);
  document.getElementById("txDirection")?.addEventListener("change", toggleLinkFields);
  document.getElementById("treasuryForm")?.addEventListener("submit", saveTransaction);
}

function showMsg(text, isErr = false) {
  const el = document.getElementById("txFormMsg");
  if (!el) return;
  el.textContent = text;
  el.className = `alert-box ${isErr ? "alert-error" : "alert-ok"}`;
  el.style.display = "block";
}

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function toggleLinkFields() {
  const cat = document.getElementById("txCategory")?.value;
  const showClient = cat === "client_collection";
  const showWo =
    cat === "client_collection" ||
    cat === "general_expense" ||
    cat === "supplier_payment";

  const clientGroup = document.getElementById("clientLinkGroup");
  const woGroup = document.getElementById("woLinkGroup");

  if (clientGroup) clientGroup.style.display = showClient ? "block" : "none";
  if (woGroup) woGroup.style.display = showWo ? "block" : "none";
}

async function loadLinks() {
  const [{ data: pr }, { data: wos }] = await Promise.all([
    supabase
      .from("projects")
      .select("id, client_name, title")
      .order("created_at", { ascending: false }),
    supabase
      .from("work_orders")
      .select("id, project_id, wo_number, item_name")
      .order("created_at", { ascending: false }),
  ]);

  projectsList = pr || [];

  let clientsOptions = [];
  const { data: cl, error: clErr } = await supabase
    .from("clients")
    .select("id, name")
    .order("name", { ascending: true });

  if (!clErr && Array.isArray(cl) && cl.length) {
    clientsOptions = cl.map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`);
  } else {
    const uniqueNames = Array.from(
      new Set(
        projectsList
          .map((p) => String(p.client_name || "").trim())
          .filter(Boolean)
      )
    );
    clientsOptions = uniqueNames.map(
      (name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`
    );
  }

  const clientSelect = document.getElementById("txClientId");
  if (clientSelect) {
    clientSelect.innerHTML =
      `<option value="">-- اختر العميل --</option>` + clientsOptions.join("");
  }

  const woSelect = document.getElementById("txWorkOrderId");
  if (woSelect) {
    woSelect.innerHTML =
      `<option value="">-- اختر أمر الشغل --</option>` +
      (wos || [])
        .map(
          (w) =>
            `<option value="${escapeHtml(w.id)}" data-project-id="${escapeHtml(w.project_id || "")}">${escapeHtml(w.wo_number)} — ${escapeHtml(w.item_name)}</option>`
        )
        .join("");
  }
}

async function uploadInvoiceIfAny() {
  const file = document.getElementById("txInvoiceFile")?.files?.[0];
  if (!file) return null;
  const ext = (file.name.split(".").pop() || "png").toLowerCase();
  const path = `invoices/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
  const { error } = await supabase.storage
    .from(SCREENSHOT_BUCKET)
    .upload(path, file, { upsert: false });
  if (error) throw new Error("فشل رفع صورة الفاتورة: " + error.message);
  const { data } = supabase.storage.from(SCREENSHOT_BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

async function saveTransaction(e) {
  e.preventDefault();
  const btn = document.getElementById("saveTxBtn");
  if (btn) btn.disabled = true;

  try {
    const direction = document.getElementById("txDirection")?.value;
    const category = document.getElementById("txCategory")?.value;
    const amount = Number(document.getElementById("txAmount")?.value || 0);
    const description = document.getElementById("txDescription")?.value.trim() || "";
    const clientRaw = document.getElementById("txClientId")?.value || "";
    const woSelect = document.getElementById("txWorkOrderId");
    const woId = woSelect?.value || null;
    const projId = woSelect?.selectedOptions?.[0]?.dataset?.projectId || null;

    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        clientRaw
      );
    const clientId = isUuid ? clientRaw : null;

    if (!amount || amount <= 0) throw new Error("برجاء إدخال مبلغ صحيح.");
    if (!description) throw new Error("برجاء إدخال البيان.");

    const finalDescription =
      !isUuid && clientRaw ? `${description} — العميل: ${clientRaw}` : description;

    const invoiceUrl = await uploadInvoiceIfAny();

    const payload = {
      direction,
      category,
      amount,
      description: finalDescription,
      client_id: clientId,
      work_order_id: woId,
      project_id: projId,
      invoice_url: invoiceUrl,
      created_by: ctx.profile.id,
    };

    const { data, error } = await supabase
      .from("treasury_transactions")
      .insert(payload)
      .select()
      .single();
    if (error) throw error;

    await logAudit(
      ctx.profile,
      "تسجيل حركة مالية",
      "treasury_transactions",
      data.id,
      {
        direction,
        category,
        amount,
        client_name: !isUuid && clientRaw ? clientRaw : undefined,
      }
    );

    window.location.href = "./treasury.html";
  } catch (err) {
    showMsg(err.message || "حدث خطأ أثناء تسجيل الحركة", true);
    if (btn) btn.disabled = false;
  }
}
