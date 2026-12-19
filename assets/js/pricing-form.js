import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";

const ctx = await initSession({
  allowedRoles: ["owner", "accounting"],
  pageTitle: "إضافة منتج",
});

const editId = new URLSearchParams(window.location.search).get("id") || "";
const TABLE_CANDIDATES = ["pricing_items", "pricing_catalog", "pricing", "catalog_items"];
let resolvedTable = null;

if (ctx) {
  bindAutoPriceCalc();
  if (editId) await loadItem();
  document.getElementById("pricingForm")?.addEventListener("submit", saveItem);
}

function showMsg(text, isErr = false) {
  const el = document.getElementById("pricingFormMsg");
  if (!el) return;
  el.textContent = text;
  el.className = `alert-box ${isErr ? "alert-error" : "alert-ok"}`;
  el.style.display = "block";
}

function computeAutoPrice() {
  const type = document.getElementById("prodPricingType")?.value || "piece";
  const unitPrice = Number(document.getElementById("prodUnitPrice")?.value || 0);
  const meterPrice = Number(document.getElementById("prodMeterPrice")?.value || 0);

  let autoPrice = 0;
  if (type === "meter") {
    autoPrice = meterPrice || unitPrice;
  } else if (type === "letters_50cm") {
    autoPrice = meterPrice ? meterPrice / 2 : unitPrice;
  } else {
    autoPrice = unitPrice || meterPrice;
  }

  const autoEl = document.getElementById("prodAutoPrice");
  if (autoEl) autoEl.value = Number.isFinite(autoPrice) ? autoPrice.toFixed(2) : "0.00";
  return Number.isFinite(autoPrice) ? Number(autoPrice.toFixed(2)) : 0;
}

function bindAutoPriceCalc() {
  ["prodPricingType", "prodUnitPrice", "prodMeterPrice"].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", computeAutoPrice);
    document.getElementById(id)?.addEventListener("change", computeAutoPrice);
  });
  computeAutoPrice();
}

async function detectTable() {
  if (resolvedTable) return resolvedTable;
  for (const tbl of TABLE_CANDIDATES) {
    const { error } = await supabase.from(tbl).select("*").limit(1);
    if (!error || !/does not exist|schema cache|404/i.test(error.message || "")) {
      resolvedTable = tbl;
      return tbl;
    }
  }
  resolvedTable = TABLE_CANDIDATES[0];
  return resolvedTable;
}

async function loadItem() {
  const table = await detectTable();
  const { data, error } = await supabase
    .from(table)
    .select("*")
    .eq("id", editId)
    .maybeSingle();

  if (error || !data) {
    showMsg(error?.message || "تعذر تحميل بيانات المنتج.", true);
    return;
  }

  const titleEl = document.getElementById("pricingFormTitle");
  if (titleEl) titleEl.textContent = `تعديل منتج: ${data.name || data.title || ""}`;

  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el && v !== undefined && v !== null) el.value = v;
  };

  setVal("prodName", data.name ?? data.title ?? "");
  setVal("prodPricingType", data.pricing_type ?? data.calc_type ?? "piece");
  setVal("prodUnitPrice", data.unit_price ?? 0);
  setVal("prodMeterPrice", data.meter_price ?? 0);
  setVal("prodNotes", data.notes ?? "");
  computeAutoPrice();
}

function isSchemaColumnError(err) {
  const msg = String(err?.message || "");
  return /column .* does not exist|schema cache|could not find the '.*' column/i.test(msg);
}

async function saveItem(e) {
  e.preventDefault();
  const btn = document.getElementById("saveProdBtn");
  if (btn) btn.disabled = true;

  try {
    const name = document.getElementById("prodName")?.value.trim() || "";
    const pricingType = document.getElementById("prodPricingType")?.value || "piece";
    const unitPrice = Number(document.getElementById("prodUnitPrice")?.value || 0);
    const meterPrice = Number(document.getElementById("prodMeterPrice")?.value || 0);
    const autoPrice = computeAutoPrice();
    const notes = document.getElementById("prodNotes")?.value.trim() || null;

    if (!name) throw new Error("برجاء إدخال اسم المنتج.");

    const table = await detectTable();
    const creatorId = ctx.profile?.id || ctx.user?.id || null;

    const payloads = [
      {
        name,
        pricing_type: pricingType,
        unit_price: unitPrice,
        meter_price: meterPrice,
        auto_price: autoPrice,
        notes,
        updated_at: new Date().toISOString(),
        ...(editId || !creatorId ? {} : { created_by: creatorId }),
      },
      {
        name,
        pricing_type: pricingType,
        unit_price: unitPrice,
        meter_price: meterPrice,
        auto_price: autoPrice,
        notes,
      },
      {
        name,
        pricing_type: pricingType,
        unit_price: unitPrice,
        meter_price: meterPrice,
        notes,
      },
    ];

    let data = null;
    let lastError = null;

    for (const payload of payloads) {
      const res = editId
        ? await supabase.from(table).update(payload).eq("id", editId).select().maybeSingle()
        : await supabase.from(table).insert(payload).select().single();

      if (!res.error) {
        data = res.data;
        lastError = null;
        break;
      }

      lastError = res.error;
      if (!isSchemaColumnError(res.error)) break;
    }

    if (lastError) throw lastError;

    try {
      await logAudit(
        ctx.profile,
        editId ? "تعديل منتج تسعير" : "إضافة منتج تسعير",
        table,
        data?.id || editId,
        { name, pricing_type: pricingType, auto_price: autoPrice }
      );
    } catch {
      // تجاهل خطأ سجل المراجعة إذا لم يكن الجدول متاحاً
    }

    showMsg("تم حفظ المنتج بنجاح.");
    window.location.href = "./pricing.html";
  } catch (err) {
    showMsg(err?.message || "حدث خطأ أثناء حفظ المنتج.", true);
    if (btn) btn.disabled = false;
  }
}
