import { supabase, SCREENSHOT_BUCKET } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";

const ctx = await initSession({ allowedRoles: ["owner", "accounting"], pageTitle: "تسجيل حركة مالية" });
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

function toggleLinkFields() {
  const cat = document.getElementById("txCategory")?.value;
  const showClient = cat === "client_collection";
  const showWo = cat === "client_collection" || cat === "general_expense" || cat === "supplier_payment";
  document.getElementById("clientLinkGroup").style.display = showClient ? "flex" : "none";
  document.getElementById("woLinkGroup").style.display = showWo ? "flex" : "none";
}

async function loadLinks() {
  const [{ data: cl }, { data: pr }, { data: wos }] = await Promise.all([
    supabase.from("clients").select("id, name").order("name", { ascending: true }),
    supabase.from("projects").select("id, client_id, client_name, title").order("created_at", { ascending: false }),
    supabase.from("work_orders").select("id, project_id, wo_number, item_name").order("created_at", { ascending: false }),
  ]);

  projectsList = pr || [];

  const clientSelect = document.getElementById("txClientId");
  if (clientSelect) {
    clientSelect.innerHTML =
      `<option value="">-- اختر العميل --</option>` +
      (cl || []).map((c) => `<option value="${c.id}">${c.name}</option>`).join("");
  }

  const woSelect = document.getElementById("txWorkOrderId");
  if (woSelect) {
    woSelect.innerHTML =
      `<option value="">-- اختر أمر الشغل --</option>` +
      (wos || []).map((w) => `<option value="${w.id}" data-project-id="${w.project_id || ""}">${w.wo_number} — ${w.item_name}</option>`).join("");
  }
}

async function uploadInvoiceIfAny() {
  const file = document.getElementById("txInvoiceFile")?.files?.[0];
  if (!file) return null;
  const ext = (file.name.split(".").pop() || "png").toLowerCase();
  const path = `invoices/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
  const { error } = await supabase.storage.from(SCREENSHOT_BUCKET).upload(path, file, { upsert: false });
  if (error) throw new Error("فشل رفع صورة الفاتورة: " + error.message);
  const { data } = supabase.storage.from(SCREENSHOT_BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

async function saveTransaction(e) {
  e.preventDefault();
  const btn = document.getElementById("saveTxBtn");
  btn.disabled = true;

  try {
    const direction = document.getElementById("txDirection").value;
    const category = document.getElementById("txCategory").value;
    const amount = Number(document.getElementById("txAmount").value || 0);
    const description = document.getElementById("txDescription").value.trim();
    const clientId = document.getElementById("txClientId").value || null;
    const woSelect = document.getElementById("txWorkOrderId");
    const woId = woSelect?.value || null;
    const projId = woSelect?.selectedOptions?.[0]?.dataset?.projectId || null;

    if (!amount || amount <= 0) throw new Error("برجاء إدخال مبلغ صحيح.");
    if (!description) throw new Error("برجاء إدخال البيان.");

    const invoiceUrl = await uploadInvoiceIfAny();

    const payload = {
      direction,
      category,
      amount,
      description,
      client_id: clientId,
      work_order_id: woId,
      project_id: projId,
      invoice_url: invoiceUrl,
      created_by: ctx.profile.id,
    };

    const { data, error } = await supabase.from("treasury_transactions").insert(payload).select().single();
    if (error) throw error;

    await logAudit(ctx.profile, "تسجيل حركة مالية", "treasury_transactions", data.id, {
      direction,
      category,
      amount,
    });

    window.location.href = "./treasury.html";
  } catch (err) {
    showMsg(err.message || "حدث خطأ أثناء تسجيل الحركة", true);
    btn.disabled = false;
  }
}
