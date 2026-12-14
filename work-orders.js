import { supabase, SCREENSHOT_BUCKET } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";
import { calculateWorkOrderPrice, DEFAULT_STAGES, DEPT_LABELS } from "./formatters.js";

const ctx = await initSession({ allowedRoles: ["owner", "accounting"], pageTitle: "إضافة / تعديل أمر شغل" });
const editId = new URLSearchParams(window.location.search).get("id") || "";

let pricingItems = [], staffList = [], existingWoNumbers = [];
let pendingFiles = [], existingUrls = [];

if (ctx) {
  bindEvents();
  await loadFormData();
}

function showMsg(text, isErr = false) {
  const el = document.getElementById("woMsg");
  if (!el) return;
  el.textContent = text;
  el.className = `alert-box ${isErr ? "alert-error" : "alert-ok"}`;
  el.style.display = "block";
}

function generateNextWoNumber() {
  let maxNum = 0;
  for (const rawCode of existingWoNumbers) {
    const match = String(rawCode || "").trim().match(/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `WO-${String(maxNum + 1).padStart(2, "0")}`;
}

function recalcPrice() {
  const pType = document.getElementById("woPricingType").value;
  document.querySelectorAll(".meter-field").forEach((el) => {
    el.style.display = pType === "meter" ? "flex" : "none";
  });
  const res = calculateWorkOrderPrice({
    pricingType: pType,
    quantity: document.getElementById("woQty").value,
    lengthM: document.getElementById("woLength").value,
    widthM: document.getElementById("woWidth").value,
    unitPrice: document.getElementById("woUnitPrice").value,
  });
  document.getElementById("woTotalPrice").value = res.totalPrice;
}

function renderThumbs() {
  const box = document.getElementById("thumbsPreview");
  const existingHtml = existingUrls.map((url, idx) => `
    <div class="thumb-item">
      <img src="${url}" alt="صورة" />
      <button type="button" onclick="window.__removeExistingImg(${idx})" style="position:absolute;top:2px;left:2px;background:#b91c1c;color:#fff;border:none;border-radius:4px;cursor:pointer;font-size:0.7rem;">✕</button>
    </div>
  `).join("");

  const pendingHtml = pendingFiles.map((file, idx) => {
    const objUrl = URL.createObjectURL(file);
    return `
      <div class="thumb-item">
        <img src="${objUrl}" alt="صورة جديدة" />
        <button type="button" onclick="window.__removePendingImg(${idx})" style="position:absolute;top:2px;left:2px;background:#b91c1c;color:#fff;border:none;border-radius:4px;cursor:pointer;font-size:0.7rem;">✕</button>
      </div>
    `;
  }).join("");

  box.innerHTML = existingHtml + pendingHtml;
}

window.__removeExistingImg = (i) => { existingUrls.splice(i, 1); renderThumbs(); };
window.__removePendingImg = (i) => { pendingFiles.splice(i, 1); renderThumbs(); };

function bindEvents() {
  ["woPricingType", "woQty", "woLength", "woWidth", "woUnitPrice"].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", recalcPrice);
    document.getElementById(id)?.addEventListener("change", recalcPrice);
  });

  document.getElementById("woPricingItemId").addEventListener("change", (e) => {
    const item = pricingItems.find((x) => x.id === e.target.value);
    if (!item) return;
    document.getElementById("woItemName").value = item.name;
    document.getElementById("woPricingType").value = item.pricing_type;
    document.getElementById("woUnitPrice").value = item.unit_price;
    recalcPrice();
  });

  const handlePaste = (e) => {
    const items = e.clipboardData?.items || [];
    for (const it of items) {
      if (it.type.startsWith("image/")) {
        const blob = it.getAsFile();
        if (blob) pendingFiles.push(new File([blob], `paste-${Date.now()}.png`, { type: blob.type }));
      }
    }
    if (pendingFiles.length) renderThumbs();
  };
  document.getElementById("pasteZone").addEventListener("paste", handlePaste);
  window.addEventListener("paste", handlePaste);

  document.getElementById("woFilesInput").addEventListener("change", (e) => {
    for (const f of e.target.files || []) pendingFiles.push(f);
    renderThumbs();
  });

  document.getElementById("woForm").addEventListener("submit", saveWorkOrder);
}

async function uploadPendingScreenshots(woId) {
  const uploaded = [];
  for (const file of pendingFiles) {
    const ext = (file.name.split(".").pop() || "png").toLowerCase();
    const path = `${woId}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
    const { error } = await supabase.storage.from(SCREENSHOT_BUCKET).upload(path, file, { upsert: false });
    if (error) throw new Error("فشل رفع الصورة: " + error.message);
    const { data } = supabase.storage.from(SCREENSHOT_BUCKET).getPublicUrl(path);
    uploaded.push(data.publicUrl);
  }
  return uploaded;
}

async function saveWorkOrder(e) {
  e.preventDefault();
  const btn = document.getElementById("saveWoBtn");
  btn.disabled = true;

  try {
    const pType = document.getElementById("woPricingType").value;
    const qty = Number(document.getElementById("woQty").value || 1);
    const lengthM = Number(document.getElementById("woLength").value || 0) || null;
    const widthM = Number(document.getElementById("woWidth").value || 0) || null;
    const unitPrice = Number(document.getElementById("woUnitPrice").value || 0);
    const calc = calculateWorkOrderPrice({ pricingType: pType, quantity: qty, lengthM, widthM, unitPrice });
    const rawWoNum = document.getElementById("woNumber").value.trim() || generateNextWoNumber();

    const payload = {
      project_id: document.getElementById("woProjectId").value,
      wo_number: rawWoNum,
      pricing_item_id: document.getElementById("woPricingItemId").value || null,
      item_name: document.getElementById("woItemName").value.trim(),
      pricing_type: pType,
      quantity: qty,
      length_m: lengthM,
      width_m: widthM,
      measured_meters: calc.measuredMeters,
      unit_price: unitPrice,
      total_price: calc.totalPrice,
      description: document.getElementById("woDescription").value.trim(),
      status: document.getElementById("woStatus").value,
      delivery_date: document.getElementById("woDeliveryDate").value || null,
      updated_at: new Date().toISOString(),
    };

    let woId = editId;
    if (editId) {
      const { error } = await supabase.from("work_orders").update(payload).eq("id", editId);
      if (error) throw error;
    } else {
      payload.created_by = ctx.profile.id;
      const { data, error } = await supabase.from("work_orders").insert(payload).select().single();
      if (error) throw error;
      woId = data.id;

      const stageRows = DEFAULT_STAGES.map((st) => ({
        work_order_id: woId,
        stage_name: st.stage_name,
        department: st.department,
        stage_order: st.stage_order,
        status: "pending",
      }));
      await supabase.from("work_order_stages").insert(stageRows);
    }

    const newUrls = await uploadPendingScreenshots(woId);
    const finalUrls = [...existingUrls, ...newUrls];
    await supabase.from("work_orders").update({ screenshot_urls: finalUrls }).eq("id", woId);

    const selectedAssignees = Array.from(document.querySelectorAll("input[name='woAssignee']:checked")).map((x) => x.value);
    await supabase.from("work_order_assignees").delete().eq("work_order_id", woId);
    if (selectedAssignees.length) {
      await supabase.from("work_order_assignees").insert(
        selectedAssignees.map((uid) => ({ work_order_id: woId, user_id: uid }))
      );
    }

    await logAudit(ctx.profile, editId ? "تعديل أمر شغل" : "إضافة أمر شغل", "work_orders", woId, {
      wo_number: payload.wo_number,
      item_name: payload.item_name,
    });

    window.location.href = "./work-orders.html";
  } catch (err) {
    showMsg(err.message || "حدث خطأ أثناء الحفظ", true);
    btn.disabled = false;
  }
}

async function loadFormData() {
  const [{ data: pr }, { data: pc }, { data: st }, { data: wos }] = await Promise.all([
    supabase.from("projects").select("id, code, title, client_name").order("created_at", { ascending: false }),
    supabase.from("pricing_items").select("*").eq("is_active", true).order("name"),
    supabase.from("profiles").select("id, full_name, role, department").eq("is_active", true),
    supabase.from("work_orders").select("id, wo_number"),
  ]);

  pricingItems = pc || [];
  staffList = st || [];
  existingWoNumbers = (wos || []).map((x) => x.wo_number);

  document.getElementById("woProjectId").innerHTML = (pr || [])
    .map((p) => `<option value="${p.id}">${p.code} — ${p.title} (${p.client_name})</option>`)
    .join("");

  document.getElementById("woPricingItemId").innerHTML =
    `<option value="">-- اختيار من التسعير أو كتابة يدوي --</option>` +
    pricingItems.map((i) => `<option value="${i.id}">${i.name} (${i.pricing_type === "meter" ? "بالمتر" : "بالقطعة"} - ${i.unit_price})</option>`).join("");

  document.getElementById("woAssigneesBox").innerHTML = staffList
    .map((m) => `<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" name="woAssignee" value="${m.id}" style="width:auto;" /> ${m.full_name} (${DEPT_LABELS[m.department] || m.role})</label>`)
    .join("");

  if (editId) {
    const [{ data: wo }, { data: asn }] = await Promise.all([
      supabase.from("work_orders").select("*").eq("id", editId).single(),
      supabase.from("work_order_assignees").select("user_id").eq("work_order_id", editId),
    ]);
    if (wo) {
      document.getElementById("woFormTitle").textContent = `تعديل أمر الشغل: ${wo.wo_number}`;
      document.getElementById("editingWoId").value = wo.id;
      document.getElementById("woProjectId").value = wo.project_id;
      document.getElementById("woNumber").value = wo.wo_number;
      document.getElementById("woPricingItemId").value = wo.pricing_item_id || "";
      document.getElementById("woItemName").value = wo.item_name;
      document.getElementById("woPricingType").value = wo.pricing_type;
      document.getElementById("woQty").value = wo.quantity;
      document.getElementById("woLength").value = wo.length_m || "";
      document.getElementById("woWidth").value = wo.width_m || "";
      document.getElementById("woUnitPrice").value = wo.unit_price;
      document.getElementById("woDeliveryDate").value = wo.delivery_date || "";
      document.getElementById("woStatus").value = wo.status;
      document.getElementById("woDescription").value = wo.description || "";
      const currentSet = new Set((asn || []).map((a) => a.user_id));
      document.querySelectorAll("input[name='woAssignee']").forEach((cb) => {
        cb.checked = currentSet.has(cb.value);
      });
      existingUrls = Array.isArray(wo.screenshot_urls) ? [...wo.screenshot_urls] : [];
      renderThumbs();
    }
  } else {
    document.getElementById("woNumber").value = generateNextWoNumber();
  }

  recalcPrice();
}
