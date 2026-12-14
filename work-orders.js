import { supabase, SCREENSHOT_BUCKET } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";
import { formatMoney, calculateWorkOrderPrice, WO_STATUS_LABELS, DEFAULT_STAGES, DEPT_LABELS } from "./formatters.js";

const ctx = await initSession({ allowedRoles: ["owner", "accounting", "technician"], pageTitle: "أوامر الشغل" });
let projects = [], pricingItems = [], staffList = [], workOrders = [], stagesByWO = {}, assigneesByWO = {};
let pendingFiles = [], existingUrls = [], activeDetailsWoId = null, activeTasksWoId = null;

const canSeePrices = ctx && (ctx.profile.role === "owner" || ctx.profile.role === "accounting");
const canDeleteWo = ctx && (ctx.profile.role === "owner" || ctx.profile.role === "accounting");

if (ctx) {
  setupRoleUI();
  bindEvents();
  await loadAll();
}

function showMsg(text, isErr = false) {
  const el = document.getElementById("woMsg");
  el.textContent = text;
  el.className = `alert-box ${isErr ? "alert-error" : "alert-ok"}`;
  el.style.display = "block";
}

function setupRoleUI() {
  if (!canSeePrices) {
    document.querySelectorAll(".price-only-field").forEach((el) => (el.style.display = "none"));
  }
  const formPanel = document.getElementById("woFormPanel");
  if (formPanel) formPanel.style.display = "none";
}

function generateNextWoNumber() {
  let maxNum = 0;
  for (const w of workOrders) {
    const raw = String(w?.wo_number || "").trim();
    const match = raw.match(/(\d+)$/);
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

function openCreateWorkOrderForm() {
  resetForm();
  const woNumEl = document.getElementById("woNumber");
  if (woNumEl && !woNumEl.value) woNumEl.value = generateNextWoNumber();
  const panel = document.getElementById("woFormPanel");
  panel.style.display = "block";
  panel.scrollIntoView({ behavior: "smooth" });
}

function hideWorkOrderForm() {
  resetForm();
  const panel = document.getElementById("woFormPanel");
  if (panel) panel.style.display = "none";
}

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
        if (blob) {
          pendingFiles.push(new File([blob], `paste-${Date.now()}.png`, { type: blob.type }));
        }
      }
    }
    if (pendingFiles.length) renderThumbs();
  };
  document.getElementById("pasteZone").addEventListener("paste", handlePaste);
  window.addEventListener("paste", (e) => {
    if (document.getElementById("woFormPanel").style.display !== "none") handlePaste(e);
  });

  document.getElementById("woFilesInput").addEventListener("change", (e) => {
    for (const f of e.target.files || []) pendingFiles.push(f);
    renderThumbs();
  });

  document.getElementById("newWoBtn")?.addEventListener("click", openCreateWorkOrderForm);
  document.getElementById("closeWoFormBtn")?.addEventListener("click", hideWorkOrderForm);
  document.getElementById("cancelWoEditBtn")?.addEventListener("click", hideWorkOrderForm);
  document.getElementById("woSearch").addEventListener("input", renderWorkOrders);
  document.getElementById("woFilterStatus").addEventListener("change", renderWorkOrders);
  document.getElementById("woForm").addEventListener("submit", saveWorkOrder);
}

function resetForm() {
  document.getElementById("editingWoId").value = "";
  document.getElementById("woFormTitle").textContent = "إضافة أمر شغل جديد";
  document.getElementById("cancelWoEditBtn").style.display = "none";
  document.getElementById("woForm").reset();
  document.getElementById("woQty").value = 1;
  document.getElementById("woUnitPrice").value = 0;
  document.getElementById("woNumber").value = generateNextWoNumber();
  pendingFiles = [];
  existingUrls = [];
  renderThumbs();
  recalcPrice();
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
    const editingId = document.getElementById("editingWoId").value;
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

    let woId = editingId;
    if (editingId) {
      const { error } = await supabase.from("work_orders").update(payload).eq("id", editingId);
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

    await logAudit(ctx.profile, editingId ? "تعديل أمر شغل" : "إضافة أمر شغل", "work_orders", woId, {
      wo_number: payload.wo_number,
      item_name: payload.item_name,
    });

    showMsg("تم حفظ أمر الشغل بنجاح.");
    hideWorkOrderForm();
    await loadAll();
  } catch (err) {
    showMsg(err.message || "حدث خطأ أثناء الحفظ", true);
  } finally {
    btn.disabled = false;
  }
}

async function loadAll() {
  const [{ data: pr }, { data: pc }, { data: st }, { data: wos }, { data: stg }, { data: asn }] = await Promise.all([
    supabase.from("projects").select("id, code, title, client_name").order("created_at", { ascending: false }),
    supabase.from("pricing_items").select("*").eq("is_active", true).order("name"),
    supabase.from("profiles").select("id, full_name, role, department").eq("is_active", true),
    supabase.from("work_orders").select("*").order("created_at", { ascending: false }),
    supabase.from("work_order_stages").select("*").order("stage_order", { ascending: true }),
    supabase.from("work_order_assignees").select("*"),
  ]);

  projects = pr || [];
  pricingItems = pc || [];
  staffList = st || [];
  workOrders = wos || [];

  document.getElementById("woProjectId").innerHTML = projects
    .map((p) => `<option value="${p.id}">${p.code} — ${p.title} (${p.client_name})</option>`)
    .join("");

  document.getElementById("woPricingItemId").innerHTML =
    `<option value="">-- اختيار من التسعير أو كتابة يدوي --</option>` +
    pricingItems.map((i) => `<option value="${i.id}">${i.name} (${i.pricing_type === "meter" ? "بالمتر" : "بالقطعة"}${canSeePrices ? ` - ${i.unit_price}` : ""})</option>`).join("");

  document.getElementById("woAssigneesBox").innerHTML = staffList
    .map((m) => `<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" name="woAssignee" value="${m.id}" style="width:auto;" /> ${m.full_name} (${DEPT_LABELS[m.department] || m.role})</label>`)
    .join("");

  stagesByWO = {};
  (stg || []).forEach((s) => {
    stagesByWO[s.work_order_id] = stagesByWO[s.work_order_id] || [];
    stagesByWO[s.work_order_id].push(s);
  });

  assigneesByWO = {};
  (asn || []).forEach((a) => {
    assigneesByWO[a.work_order_id] = assigneesByWO[a.work_order_id] || [];
    assigneesByWO[a.work_order_id].push(a.user_id);
  });

  if (!document.getElementById("woNumber").value) {
    document.getElementById("woNumber").value = generateNextWoNumber();
  }

  recalcPrice();
  renderWorkOrders();
}

window.__openWoDetails = (woId) => {
  activeDetailsWoId = activeDetailsWoId === woId ? null : woId;
  if (activeDetailsWoId !== woId && activeTasksWoId === woId) {
    activeTasksWoId = null;
  }
  renderWorkOrders();
  const box = document.getElementById("woDetailsBox");
  if (box && activeDetailsWoId) {
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
};

window.__openWoTasks = (woId) => {
  activeDetailsWoId = woId;
  activeTasksWoId = activeTasksWoId === woId ? null : woId;
  renderWorkOrders();
  const box = document.getElementById("woDetailsBox");
  if (box) box.scrollIntoView({ behavior: "smooth", block: "nearest" });
};

window.__deleteWO = async (woId, woNumber) => {
  if (!canDeleteWo) return showMsg("ليس لديك صلاحية حذف أمر الشغل.", true);
  if (!confirm(`هل أنت متأكد من حذف أمر الشغل (${woNumber})؟`)) return;

  const { error } = await supabase.from("work_orders").delete().eq("id", woId);
  if (error) return showMsg(error.message, true);

  await logAudit(ctx.profile, "حذف أمر شغل", "work_orders", woId, { wo_number: woNumber });
  if (activeDetailsWoId === woId) activeDetailsWoId = null;
  if (activeTasksWoId === woId) activeTasksWoId = null;
  showMsg("تم حذف أمر الشغل بنجاح.");
  await loadAll();
};

function renderWorkOrders() {
  const q = document.getElementById("woSearch").value.trim().toLowerCase();
  const statusFilter = document.getElementById("woFilterStatus").value;
  const projMap = Object.fromEntries(projects.map((p) => [p.id, p]));
  const staffMap = Object.fromEntries(staffList.map((s) => [s.id, s]));

  const filtered = workOrders.filter((w) => {
    const p = projMap[w.project_id];
    const matchQ = !q ||
      w.wo_number.toLowerCase().includes(q) ||
      w.item_name.toLowerCase().includes(q) ||
      (p && (p.code.toLowerCase().includes(q) || p.title.toLowerCase().includes(q) || (p.client_name || "").toLowerCase().includes(q)));
    const matchSt = !statusFilter || w.status === statusFilter;
    return matchQ && matchSt;
  });

  const listEl = document.getElementById("workOrdersList");
  if (!filtered.length) {
    listEl.innerHTML = `<p style="color:var(--muted);">لا توجد أوامر شغل.</p>`;
    return;
  }

  const mainTableHtml = `
    <div class="table-wrap" style="margin-bottom:18px;">
      <table>
        <thead>
          <tr>
            <th>كود أمر الشغل</th>
            <th>اسم المشروع</th>
            <th>اسم العميل</th>
            <th>الحالة</th>
            <th>عدد وأهمية أمر الشغل</th>
            <th>المهام</th>
            <th>الإجراءات</th>
          </tr>
        </thead>
        <tbody>
          ${filtered.map((w) => {
            const p = projMap[w.project_id];
            const importanceText = canSeePrices
              ? `${w.quantity} | ${formatMoney(w.total_price)}`
              : `${w.quantity} ${w.pricing_type === "meter" ? "م" : "قطعة"}`;
            return `
              <tr>
                <td class="ltr-code"><strong>${w.wo_number}</strong></td>
                <td>${p ? p.title : w.item_name}</td>
                <td>${p ? (p.client_name || "-") : "-"}</td>
                <td><span class="badge badge-warning">${WO_STATUS_LABELS[w.status] || w.status}</span></td>
                <td style="font-weight:700;color:var(--success);">${importanceText}</td>
                <td>
                  <button type="button" class="btn btn-info btn-sm" onclick="window.__openWoTasks('${w.id}')">المهام</button>
                </td>
                <td>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button type="button" class="btn btn-secondary btn-sm" onclick="window.__openWoDetails('${w.id}')">التفاصيل</button>
                    <a class="btn btn-primary btn-sm" href="work-order-print.html?id=${w.id}">طباعة</a>
                    <button type="button" class="btn btn-ghost btn-sm" onclick="window.__editWO('${w.id}')">تعديل</button>
                    ${canDeleteWo ? `<button type="button" class="btn btn-danger btn-sm" onclick="window.__deleteWO('${w.id}', '${w.wo_number}')">حذف</button>` : ""}
                  </div>
                </td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>
    </div>
  `;

  const selectedWo = workOrders.find((x) => x.id === activeDetailsWoId);
  let detailsHtml = "";

  if (selectedWo) {
    const p = projMap[selectedWo.project_id];
    const assignedNames = (assigneesByWO[selectedWo.id] || []).map((uid) => staffMap[uid]?.full_name).filter(Boolean);
    const stages = stagesByWO[selectedWo.id] || [];
    const imgs = Array.isArray(selectedWo.screenshot_urls) ? selectedWo.screenshot_urls : [];

    const stagesHtml = stages.map((st) => {
      const done = st.status === "completed";
      const canComplete = !done && (
        ctx.profile.role === "owner" ||
        ctx.profile.role === "accounting" ||
        (ctx.profile.role === "technician" && ctx.profile.department === st.department)
      );
      return `
        <div style="display:inline-flex;align-items:center;gap:6px;background:var(--bg);border:1px solid var(--border);padding:6px 10px;border-radius:8px;margin:3px;">
          <span class="badge ${done ? "badge-success" : "badge-muted"}">${done ? "✓" : "○"} ${st.stage_name}</span>
          ${canComplete ? `<button class="btn btn-success btn-sm" onclick="window.__completeStage('${selectedWo.id}', '${st.id}', '${st.stage_name}')">إتمام ${st.stage_name}</button>` : ""}
        </div>
      `;
    }).join("");

    const tasksListHtml = activeTasksWoId === selectedWo.id ? `
      <div class="panel" style="background:var(--surface);border:1px dashed var(--border);margin-top:12px;padding:12px;">
        <div style="font-weight:700;margin-bottom:8px;">مهام أمر الشغل (${selectedWo.wo_number} — ${selectedWo.item_name})</div>
        <div style="font-size:0.88rem;color:var(--muted);">
          ${stages.length
            ? stages.map((st, i) => `<div style="margin-bottom:4px;">${i + 1}. <strong>${st.stage_name}</strong> — ${st.status === "completed" ? "مكتملة" : "قيد التنفيذ"}</div>`).join("")
            : "سيتم تخصيص المهام الخاصة بهذا الأمر فور تحديد أسماء المهام."}
        </div>
      </div>
    ` : "";

    detailsHtml = `
      <div id="woDetailsBox" class="panel" style="background:var(--bg);margin-bottom:14px;">
        <div class="panel-header" style="margin-bottom:10px;">
          <div>
            <span class="badge badge-info ltr-code">${p ? p.code : ""}</span>
            <span class="badge badge-muted ltr-code">${selectedWo.wo_number}</span>
            <strong style="font-size:1.05rem;margin-right:6px;">${selectedWo.item_name}</strong>
            <span class="badge badge-warning">${WO_STATUS_LABELS[selectedWo.status] || selectedWo.status}</span>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            ${canSeePrices ? `<span style="font-weight:800;color:var(--success);">${formatMoney(selectedWo.total_price)}</span>` : ""}
            <button type="button" class="btn btn-info btn-sm" onclick="window.__openWoTasks('${selectedWo.id}')">المهام</button>
            <button type="button" class="btn btn-ghost btn-sm" onclick="window.__editWO('${selectedWo.id}')">✎ تعديل</button>
            <a class="btn btn-primary btn-sm" href="work-order-print.html?id=${selectedWo.id}">🖨 طباعة A4</a>
            ${canDeleteWo ? `<button type="button" class="btn btn-danger btn-sm" onclick="window.__deleteWO('${selectedWo.id}', '${selectedWo.wo_number}')">حذف</button>` : ""}
            <button type="button" class="btn btn-ghost btn-sm" onclick="window.__openWoDetails(null)">إغلاق التفاصيل</button>
          </div>
        </div>

        <div style="font-size:0.88rem;color:var(--muted);margin-bottom:8px;">
          اسم الأمر: <strong>${selectedWo.item_name}</strong> |
          اسم المشروع: <strong>${p ? p.title : "-"}</strong> |
          العميل: <strong>${p ? (p.client_name || "-") : "-"}</strong> |
          تاريخ التسليم: <strong>${selectedWo.delivery_date || "-"}</strong> |
          الكمية: ${selectedWo.quantity} ${selectedWo.pricing_type === "meter" ? `(${selectedWo.measured_meters} م)` : "قطعة"} |
          الفريق: ${assignedNames.length ? assignedNames.join("، ") : "غير محدد"}
        </div>

        ${selectedWo.description ? `<p style="margin:6px 0 10px;font-size:0.92rem;">${selectedWo.description}</p>` : ""}

        ${imgs.length ? `<div class="thumbs-row" style="margin-bottom:10px;">${imgs.map((u) => `<a href="${u}" target="_blank" class="thumb-item"><img src="${u}" alt="اسكرين شوت" /></a>`).join("")}</div>` : ""}

        <div style="margin-top:8px;">${stagesHtml}</div>
        ${tasksListHtml}
      </div>
    `;
  }

  listEl.innerHTML = mainTableHtml + detailsHtml;
}

window.__editWO = (woId) => {
  const w = workOrders.find((x) => x.id === woId);
  if (!w) return;
  document.getElementById("woFormPanel").style.display = "block";
  document.getElementById("editingWoId").value = w.id;
  document.getElementById("woFormTitle").textContent = `تعديل أمر الشغل: ${w.wo_number}`;
  document.getElementById("cancelWoEditBtn").style.display = "inline-flex";
  document.getElementById("woProjectId").value = w.project_id;
  document.getElementById("woNumber").value = w.wo_number;
  document.getElementById("woPricingItemId").value = w.pricing_item_id || "";
  document.getElementById("woItemName").value = w.item_name;
  document.getElementById("woPricingType").value = w.pricing_type;
  document.getElementById("woQty").value = w.quantity;
  document.getElementById("woLength").value = w.length_m || "";
  document.getElementById("woWidth").value = w.width_m || "";
  document.getElementById("woUnitPrice").value = w.unit_price;
  document.getElementById("woDeliveryDate").value = w.delivery_date || "";
  document.getElementById("woStatus").value = w.status;
  document.getElementById("woDescription").value = w.description || "";

  const currentAssigned = new Set(assigneesByWO[w.id] || []);
  document.querySelectorAll("input[name='woAssignee']").forEach((cb) => {
    cb.checked = currentAssigned.has(cb.value);
  });

  existingUrls = Array.isArray(w.screenshot_urls) ? [...w.screenshot_urls] : [];
  pendingFiles = [];
  renderThumbs();
  recalcPrice();
  document.getElementById("woFormPanel").scrollIntoView({ behavior: "smooth" });
};

window.__completeStage = async (woId, stageId, stageName) => {
  const { error } = await supabase
    .from("work_order_stages")
    .update({
      status: "completed",
      completed_by: ctx.profile.id,
      completed_at: new Date().toISOString(),
    })
    .eq("id", stageId);

  if (error) return showMsg(error.message, true);

  const { data: updatedStages } = await supabase.from("work_order_stages").select("status").eq("work_order_id", woId);
  const allDone = (updatedStages || []).length > 0 && updatedStages.every((s) => s.status === "completed");
  await supabase.from("work_orders").update({
    status: allDone ? "ready" : "in_progress",
    updated_at: new Date().toISOString(),
  }).eq("id", woId);

  await logAudit(ctx.profile, `إتمام مرحلة: ${stageName}`, "work_order_stages", stageId, { work_order_id: woId });
  await loadAll();
};
