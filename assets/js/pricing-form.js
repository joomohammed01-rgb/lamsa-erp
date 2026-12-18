import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";

const ctx = await initSession({ allowedRoles: ["owner", "accounting"], pageTitle: "إضافة منتج" });
const editId = new URLSearchParams(window.location.search).get("id") || "";

if (ctx) {
  bindAutoPrice();
  if (editId) await loadExisting();
  recalcAutoPrice();
  document.getElementById("pricingForm")?.addEventListener("submit", saveProduct);
}

function showMsg(text, isErr = false) {
  const el = document.getElementById("pricingFormMsg");
  if (!el) return;
  el.textContent = text;
  el.className = `alert-box ${isErr ? "alert-error" : "alert-ok"}`;
  el.style.display = "block";
}

function recalcAutoPrice() {
  const pricingType = document.getElementById("prodPricingType")?.value || "piece";
  const unitPrice = Number(document.getElementById("prodUnitPrice")?.value || 0);
  const meterPrice = Number(document.getElementById("prodMeterPrice")?.value || 0);

  let effectivePrice = 0;
  if (pricingType === "meter" || pricingType === "letters_50cm") {
    effectivePrice = meterPrice > 0 ? meterPrice : unitPrice;
  } else {
    effectivePrice = unitPrice > 0 ? unitPrice : meterPrice;
  }

  const autoEl = document.getElementById("prodAutoPrice");
  if (autoEl) autoEl.value = effectivePrice;
  return effectivePrice;
}

function bindAutoPrice() {
  ["prodPricingType", "prodUnitPrice", "prodMeterPrice"].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", recalcAutoPrice);
    document.getElementById(id)?.addEventListener("change", recalcAutoPrice);
  });
}

async function loadExisting() {
  const { data } = await supabase.from("pricing_items").select("*").eq("id", editId).single();
  if (data) {
    document.getElementById("pricingFormTitle").textContent = `تعديل منتج: ${data.name || ""}`;
    document.getElementById("prodName").value = data.name || "";
    document.getElementById("prodPricingType").value = data.pricing_type || "piece";
    document.getElementById("prodUnitPrice").value = data.unit_price ?? 0;
    document.getElementById("prodMeterPrice").value = data.meter_price ?? data.unit_price ?? 0;
    document.getElementById("prodNotes").value = data.notes || "";
  }
}

async function saveProduct(e) {
  e.preventDefault();
  const btn = document.getElementById("saveProdBtn");
  btn.disabled = true;

  try {
    const name = document.getElementById("prodName").value.trim();
    const pricingType = document.getElementById("prodPricingType").value;
    const unitPrice = Number(document.getElementById("prodUnitPrice").value || 0);
    const meterPrice = Number(document.getElementById("prodMeterPrice").value || 0);
    const notes = document.getElementById("prodNotes").value.trim();
    const autoPrice = recalcAutoPrice();

    if (!name) throw new Error("برجاء إدخال اسم المنتج.");

    const isMeterBased = pricingType === "meter" || pricingType === "letters_50cm";
    const payload = {
      name,
      pricing_type: pricingType,
      unit_price: autoPrice,
      meter_price: isMeterBased ? (meterPrice || autoPrice) : meterPrice,
      notes: notes || null,
      is_active: true,
    };

    if (editId) {
      const { error } = await supabase.from("pricing_items").update(payload).eq("id", editId);
      if (error) throw error;
      await logAudit(ctx.profile, "تعديل منتج في التسعير", "pricing_items", editId, { name, unit_price: autoPrice });
    } else {
      const { data, error } = await supabase.from("pricing_items").insert(payload).select().single();
      if (error) throw error;
      await logAudit(ctx.profile, "إضافة منتج في التسعير", "pricing_items", data.id, { name, unit_price: autoPrice });
    }

    window.location.href = "./pricing.html";
  } catch (err) {
    showMsg(err.message || "حدث خطأ أثناء حفظ المنتج", true);
    btn.disabled = false;
  }
}
