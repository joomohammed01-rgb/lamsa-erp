import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";

const ctx = await initSession({
  allowedRoles: ["owner", "accounting"],
  pageTitle: "أمر شغل",
});

const params = new URLSearchParams(window.location.search);
const editId = params.get("id") || "";
const presetProjectId = params.get("project_id") || "";

if (ctx) {
  await loadProjectsSelect();
  if (editId) await loadWorkOrder();
  document.getElementById("woForm")?.addEventListener("submit", saveWorkOrder);
}

function showMsg(text, isErr = false) {
  const el = document.getElementById("woFormMsg");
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

async function loadProjectsSelect() {
  const { data = [] } = await supabase
    .from("projects")
    .select("id, code, title, client_name")
    .order("created_at", { ascending: false });

  const sel = document.getElementById("woProjectId");
  if (!sel) return;

  sel.innerHTML =
    `<option value="">-- اختر المشروع --</option>` +
    data
      .map(
        (p) =>
          `<option value="${escapeHtml(p.id)}">${escapeHtml(p.code || "")} — ${escapeHtml(p.title || "")} (${escapeHtml(p.client_name || "")})</option>`
      )
      .join("");

  if (presetProjectId) sel.value = presetProjectId;
}

async function loadWorkOrder() {
  const { data, error } = await supabase
    .from("work_orders")
    .select("*")
    .eq("id", editId)
    .single();

  if (error || !data) {
    showMsg(error?.message || "تعذر تحميل أمر الشغل.", true);
    return;
  }

  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.value = v ?? "";
  };

  setVal("woProjectId", data.project_id);
  setVal("woNumber", data.wo_number);
  setVal("woItemName", data.item_name);
  setVal("woMaquetteCode", data.maquette_code);
  setVal("woPricingType", data.pricing_type || "piece");
  setVal("woQuantity", data.quantity ?? 1);
  setVal("woLengthM", data.length_m ?? "");
  setVal("woWidthM", data.width_m ?? "");
  setVal("woTotalPrice", data.total_price ?? 0);
  setVal("woDeliveryDate", data.delivery_date ? String(data.delivery_date).slice(0, 10) : "");
  setVal("woDescription", data.description);
}

async function saveWorkOrder(e) {
  e.preventDefault();
  const btn = document.getElementById("saveWoBtn");
  if (btn) btn.disabled = true;

  try {
    const projectId = document.getElementById("woProjectId")?.value || "";
    const woNumber = document.getElementById("woNumber")?.value.trim() || "";
    const itemName = document.getElementById("woItemName")?.value.trim() || "";
    const maquetteCode = document.getElementById("woMaquetteCode")?.value.trim() || "";
    const pricingType = document.getElementById("woPricingType")?.value || "piece";
    const quantity = Number(document.getElementById("woQuantity")?.value || 1);
    const lengthM = Number(document.getElementById("woLengthM")?.value || 0) || null;
    const widthM = Number(document.getElementById("woWidthM")?.value || 0) || null;
    const measuredMeters =
      lengthM && widthM ? Number((lengthM * widthM * Math.max(1, quantity)).toFixed(2)) : null;
    const totalPrice = Number(document.getElementById("woTotalPrice")?.value || 0);
    const deliveryDate = document.getElementById("woDeliveryDate")?.value || null;
    const description = document.getElementById("woDescription")?.value.trim() || "";

    if (!projectId || !itemName) {
      throw new Error("برجاء اختيار المشروع وإدخال اسم البند / أمر الشغل.");
    }

    const payload = {
      project_id: projectId,
      wo_number: woNumber || `WO-${Date.now().toString().slice(-6)}`,
      item_name: itemName,
      maquette_code: maquetteCode || null,
      pricing_type: pricingType,
      quantity,
      length_m: lengthM,
      width_m: widthM,
      measured_meters: measuredMeters,
      total_price: totalPrice,
      delivery_date: deliveryDate,
      description: description || null,
      updated_at: new Date().toISOString(),
    };

    if (editId) {
      const { error } = await supabase.from("work_orders").update(payload).eq("id", editId);
      if (error) throw error;
      await logAudit(ctx.profile, "تعديل أمر شغل", "work_orders", editId, {
        wo_number: payload.wo_number,
        item_name: itemName,
      });
    } else {
      payload.created_by = ctx.profile.id;
      const { data, error } = await supabase.from("work_orders").insert(payload).select().single();
      if (error) throw error;
      await logAudit(ctx.profile, "إضافة أمر شغل", "work_orders", data.id, {
        wo_number: payload.wo_number,
        item_name: itemName,
      });
    }

    window.location.href = "./work-orders.html";
  } catch (err) {
    showMsg(err.message || "حدث خطأ أثناء حفظ أمر الشغل", true);
    if (btn) btn.disabled = false;
  }
}
