import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";

const ctx = await initSession({
  allowedRoles: ["owner", "accounting", "sales", "production"],
  pageTitle: "إنشاء / تعديل أمر شغل",
});

const editId =
  new URLSearchParams(window.location.search).get("id") ||
  document.getElementById("editingWoId")?.value ||
  "";

let pricingItems = [];
let pendingImages = [];

if (ctx) {
  await Promise.all([loadProjects(), loadPricingItems()]);
  bindEvents();
  if (editId) {
    await loadWorkOrder();
  } else {
    await initAutoCodePreview();
  }
  recalcTotal();
}

function showMsg(text, isErr = false) {
  const el = document.getElementById("woMsg");
  if (!el) return;
  el.textContent = text;
  el.className = `alert-box ${isErr ? "alert-error" : "alert-ok"}`;
  el.style.display = "block";
}

function normalizePricingType(val) {
  const clean = String(val || "piece").trim().toLowerCase();
  if (["piece", "meter", "letters_50cm"].includes(clean)) return clean;
  if (["letters", "letters50", "letters_50", "50cm", "حروف"].includes(clean)) {
    return "letters_50cm";
  }
  if (["m", "m2", "meter", "meters"].includes(clean)) return "meter";
  return "piece";
}

function isSchemaColumnError(err) {
  const msg = String(err?.message || "");
  return /column .* does not exist|schema cache|could not find the '.*' column/i.test(msg);
}

async function generateNextWoCode() {
  const { data, error } = await supabase
    .from("work_orders")
    .select("code");

  let maxNum = 0;
  if (!error && Array.isArray(data)) {
    for (const row of data) {
      const m = String(row.code || "").trim().match(/^WO-(\d+)$/i);
      if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n > maxNum) maxNum = n;
      }
    }
  }
  return `WO-${String(maxNum + 1).padStart(4, "0")}`;
}

async function initAutoCodePreview() {
  const autoCodeEl = document.getElementById("woAutoCode");
  if (!autoCodeEl) return;
  if (!autoCodeEl.value.trim()) {
    autoCodeEl.value = await generateNextWoCode();
  }
}

async function loadProjects() {
  const select = document.getElementById("woProjectId");
  if (!select) return;

  const { data, error } = await supabase
    .from("projects")
    .select("id, code, name, title, client_name")
    .order("created_at", { ascending: false });

  if (error) {
    console.warn("loadProjects error:", error.message);
    return;
  }

  select.innerHTML = `<option value="">اختر المشروع...</option>`;
  for (const p of data || []) {
    const label = [
      p.name || p.title || "مشروع",
      p.code ? `— ${p.code}` : "",
      p.client_name ? `(${p.client_name})` : "",
    ]
      .filter(Boolean)
      .join(" ");
    const opt = document.createElement("option");
    opt.value = p.id;
    opt.textContent = label;
    select.appendChild(opt);
  }
}

async function loadPricingItems() {
  const select = document.getElementById("woPricingItemId");
  if (!select) return;

  const tables = ["pricing_items", "pricing_catalog", "pricing", "catalog_items"];
  let rows = [];

  for (const tbl of tables) {
    const { data, error } = await supabase.from(tbl).select("*").order("name", { ascending: true });
    if (!error && Array.isArray(data)) {
      rows = data;
      break;
    }
  }

  pricingItems = rows;
  select.innerHTML = `<option value="">اختر المنتج / الخامة (اختياري)...</option>`;

  for (const item of pricingItems) {
    const title = item.name || item.title || item.item_name || "منتج بدون اسم";
    const price = item.auto_price ?? item.default_price ?? item.meter_price ?? item.unit_price ?? "";
    const opt = document.createElement("option");
    opt.value = item.id;
    opt.textContent =
      price !== "" && Number(price) > 0 ? `${title} (${Number(price).toFixed(2)})` : title;
    select.appendChild(opt);
  }
}

function applySelectedPricingItem() {
  const id = document.getElementById("woPricingItemId")?.value || "";
  if (!id) return;

  const item = pricingItems.find((x) => String(x.id) === String(id));
  if (!item) return;

  const nameInput = document.getElementById("woItemName");
  if (nameInput && !nameInput.value.trim()) {
    nameInput.value = item.name || item.title || "";
  }

  const typeSelect = document.getElementById("woPricingType");
  const itemType = normalizePricingType(item.pricing_type || item.calculation_method || "piece");
  if (typeSelect) {
    typeSelect.value = itemType;
  }

  const priceInput = document.getElementById("woUnitPrice");
  const price =
    itemType === "meter"
      ? (item.meter_price ?? item.auto_price ?? item.default_price ?? item.unit_price ?? 0)
      : (item.auto_price ?? item.default_price ?? item.unit_price ?? item.meter_price ?? 0);

  if (priceInput) {
    priceInput.value = Number(price || 0);
  }

  recalcTotal();
}

function recalcTotal() {
  const type = normalizePricingType(document.getElementById("woPricingType")?.value || "piece");
  const qty = Number(document.getElementById("woQty")?.value || 1);
  const lengthCm = Number(document.getElementById("woLength")?.value || 0);
  const widthCm = Number(document.getElementById("woWidth")?.value || 0);
  const unitPrice = Number(document.getElementById("woUnitPrice")?.value || 0);

  let factor = qty;
  let hint = "";

  if (type === "meter") {
    const areaM2 = lengthCm > 0 && widthCm > 0 ? (lengthCm / 100) * (widthCm / 100) : 1;
    factor = qty * areaM2;
    hint = lengthCm > 0 && widthCm > 0 ? `المساحة: ${areaM2.toFixed(2)} م²` : "";
  } else if (type === "letters_50cm") {
    const baseCm = Math.max(lengthCm, widthCm);
    const units50 = baseCm > 0 ? baseCm / 50 : 1;
    factor = qty * units50;
    hint = baseCm > 0 ? `وحدات 50 سم: ${units50.toFixed(2)}` : "";
  }

  const total = factor * unitPrice;
  const totalEl = document.getElementById("woTotalPrice");
  if (totalEl) totalEl.value = Number.isFinite(total) ? total.toFixed(2) : "0.00";

  const hintEl = document.getElementById("woMeasuredHint");
  if (hintEl) hintEl.textContent = hint;
}

function renderThumbs() {
  const box = document.getElementById("thumbsPreview");
  if (!box) return;
  box.innerHTML = "";
  pendingImages.forEach((file, idx) => {
    const wrap = document.createElement("div");
    wrap.className = "thumb-item";
    const img = document.createElement("img");
    img.src = URL.createObjectURL(file);
    img.alt = file.name || `image-${idx + 1}`;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "×";
    btn.onclick = () => {
      pendingImages.splice(idx, 1);
      renderThumbs();
    };
    wrap.append(img, btn);
    box.appendChild(wrap);
  });
}

function bindEvents() {
  document.getElementById("woPricingItemId")?.addEventListener("change", applySelectedPricingItem);
  ["woPricingType", "woQty", "woLength", "woWidth", "woUnitPrice"].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", recalcTotal);
    document.getElementById(id)?.addEventListener("change", recalcTotal);
  });

  document.getElementById("woFilesInput")?.addEventListener("change", (e) => {
    const files = Array.from(e.target.files || []);
    pendingImages.push(...files);
    renderThumbs();
  });

  document.getElementById("pasteZone")?.addEventListener("paste", (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imgs = items
      .filter((it) => it.type.startsWith("image/"))
      .map((it) => it.getAsFile())
      .filter(Boolean);
    if (imgs.length) {
      pendingImages.push(...imgs);
      renderThumbs();
    }
  });

  document.getElementById("woForm")?.addEventListener("submit", saveWorkOrder);
}

async function loadWorkOrder() {
  const { data, error } = await supabase.from("work_orders").select("*").eq("id", editId).maybeSingle();
  if (error || !data) {
    showMsg(error?.message || "تعذر تحميل أمر الشغل.", true);
    return;
  }

  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el && v !== undefined && v !== null) el.value = v;
  };

  setVal("editingWoId", data.id);
  setVal("woProjectId", data.project_id);
  setVal("woNumber", data.wo_number ?? data.order_number ?? "");
  setVal("woAutoCode", data.code ?? "");
  setVal("woPricingItemId", data.pricing_item_id ?? "");
  setVal("woItemName", data.item_name ?? data.title ?? "");
  setVal("woPricingType", normalizePricingType(data.pricing_type ?? "piece"));
  setVal("woQty", data.qty ?? 1);
  setVal("woLength", data.length_cm ?? "");
  setVal("woWidth", data.width_cm ?? "");
  setVal("woUnitPrice", data.unit_price ?? 0);
  setVal("woDeliveryDate", data.delivery_date ? String(data.delivery_date).slice(0, 10) : "");
  setVal("woDescription", data.notes ?? data.description ?? "");
  recalcTotal();
}

async function saveWorkOrder(e) {
  e.preventDefault();
  const btn = document.getElementById("saveWoBtn");
  if (btn) btn.disabled = true;

  try {
    const projectId = document.getElementById("woProjectId")?.value || "";
    const orderNumber = document.getElementById("woNumber")?.value.trim() || "";
    const pricingItemId = document.getElementById("woPricingItemId")?.value || null;
    const itemName = document.getElementById("woItemName")?.value.trim() || "";
    const pricingType = normalizePricingType(document.getElementById("woPricingType")?.value || "piece");
    const qty = Number(document.getElementById("woQty")?.value || 1);
    const lengthCm = Number(document.getElementById("woLength")?.value || 0) || null;
    const widthCm = Number(document.getElementById("woWidth")?.value || 0) || null;
    const unitPrice = Number(document.getElementById("woUnitPrice")?.value || 0);
    const totalPrice = Number(document.getElementById("woTotalPrice")?.value || 0);
    const deliveryDate = document.getElementById("woDeliveryDate")?.value || null;
    const notes = document.getElementById("woDescription")?.value.trim() || null;

    if (!projectId || !orderNumber || !itemName) {
      throw new Error("برجاء استكمال الحقول المطلوبة (المشروع، رقم الأمر، اسم البند).");
    }

    const existingCode = document.getElementById("woAutoCode")?.value.trim() || "";
    const autoCode = editId
      ? (existingCode || await generateNextWoCode())
      : await generateNextWoCode();

    const autoCodeEl = document.getElementById("woAutoCode");
    if (autoCodeEl) autoCodeEl.value = autoCode;

    const basePayload = {
      code: autoCode,
      wo_number: orderNumber,
      order_number: orderNumber,
      project_id: projectId,
      pricing_item_id: pricingItemId,
      item_name: itemName,
      pricing_type: pricingType,
      qty,
      length_cm: lengthCm,
      width_cm: widthCm,
      unit_price: unitPrice,
      total_price: totalPrice,
      delivery_date: deliveryDate,
      notes,
      updated_at: new Date().toISOString(),
    };

    const candidates = [
      basePayload,
      (() => {
        const { updated_at, ...rest } = basePayload;
        return rest;
      })(),
      (() => {
        const { updated_at, delivery_date, ...rest } = basePayload;
        return rest;
      })(),
    ];

    let data = null;
    let lastError = null;

    for (const payload of candidates) {
      const res = editId
        ? await supabase.from("work_orders").update(payload).eq("id", editId).select().single()
        : await supabase.from("work_orders").insert(payload).select().single();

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
        editId ? "تعديل أمر شغل" : "إنشاء أمر شغل",
        "work_orders",
        resDataId(data, editId),
        { code: autoCode, order_number: orderNumber, item_name: itemName, total_price: totalPrice }
      );
    } catch {
      // تجاهل خطأ سجل المراجعة إن لم يكن متاحاً
    }

    window.location.href = "./work-orders.html";
  } catch (err) {
    showMsg(err?.message || "حدث خطأ أثناء حفظ أمر الشغل.", true);
    if (btn) btn.disabled = false;
  }
}

function resDataId(data, fallbackId) {
  return data?.id || fallbackId;
}
