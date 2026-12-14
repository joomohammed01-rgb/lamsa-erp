import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";
import { formatMoney, todayISO } from "./formatters.js";

const sessionCtx = await initSession({ allowedRoles: ["owner", "accounting"], pageTitle: "المشاريع" });
let allProjects = [], allWOs = [], allPayments = [], allInvMovs = [];
let editingProjectId = null;

if (sessionCtx) {
  bindEvents();
  await refreshAll();
}

function showMsg(text, isErr = false) {
  const el = document.getElementById("projMsg");
  if (!el) return;
  el.textContent = text;
  el.className = `alert-box ${isErr ? "alert-error" : "alert-ok"}`;
  el.style.display = "block";
}

function switchView(view) {
  const listEl = document.getElementById("projectsListView");
  const formEl = document.getElementById("projectFormView");
  const detailsEl = document.getElementById("projectDetailsView");
  if (listEl) listEl.style.display = view === "list" ? "block" : "none";
  if (formEl) formEl.style.display = view === "form" ? "block" : "none";
  if (detailsEl) detailsEl.style.display = view === "details" ? "block" : "none";
}

async function generateNextProjectCodeFallback() {
  let sourceList = Array.isArray(allProjects) ? allProjects : [];
  if (!sourceList.length) {
    const { data } = await supabase.from("projects").select("code");
    sourceList = data || [];
  }

  let maxNum = 0;
  for (const row of sourceList) {
    const rawCode = String(row?.code || "").trim();
    const match = rawCode.match(/^PR\s*(\d+)$/i);
    if (match) {
      const num = Number(match[1]);
      if (Number.isFinite(num) && num > maxNum) {
        maxNum = num;
      }
    }
  }

  return `PR ${maxNum + 1}`;
}

async function openCreateProjectView() {
  editingProjectId = null;
  const form = document.getElementById("createProjectForm");
  const titleEl = document.getElementById("projectFormTitle");
  const saveBtn = document.getElementById("saveProjectBtn");
  const codeInput = document.getElementById("projCode");

  form.reset();
  if (titleEl) titleEl.textContent = "إضافة مشروع جديد";
  if (saveBtn) saveBtn.textContent = "حفظ المشروع";
  if (codeInput) codeInput.value = "جاري التوليد...";

  switchView("form");

  const { data, error } = await supabase.rpc("next_project_code");
  if (!error && data) {
    if (codeInput) codeInput.value = String(data).trim();
    return;
  }

  const fallbackCode = await generateNextProjectCodeFallback();
  if (codeInput) codeInput.value = fallbackCode;
}

function openEditProjectView(projectId) {
  const proj = allProjects.find((p) => p.id === projectId);
  if (!proj) return;
  editingProjectId = proj.id;

  const titleEl = document.getElementById("projectFormTitle");
  const saveBtn = document.getElementById("saveProjectBtn");
  if (titleEl) titleEl.textContent = `تعديل مشروع (${proj.code})`;
  if (saveBtn) saveBtn.textContent = "تحديث المشروع";

  document.getElementById("projCode").value = proj.code || "";
  document.getElementById("projTitle").value = proj.title || "";
  document.getElementById("projClient").value = proj.client_name || "";
  document.getElementById("projPhone").value = proj.client_phone || "";
  document.getElementById("projNotes").value = proj.notes || "";

  switchView("form");
}

function bindEvents() {
  document.getElementById("openCreateProjectBtn")?.addEventListener("click", openCreateProjectView);
  document.getElementById("backToProjectsBtn")?.addEventListener("click", () => {
    editingProjectId = null;
    switchView("list");
  });
  document.getElementById("cancelProjectFormBtn")?.addEventListener("click", () => {
    editingProjectId = null;
    switchView("list");
  });
  document.getElementById("backFromDetailsBtn")?.addEventListener("click", () => switchView("list"));

  document.getElementById("createProjectForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = document.getElementById("projCode").value.trim();
    const title = document.getElementById("projTitle").value.trim();
    const client_name = document.getElementById("projClient").value.trim();
    const client_phone = document.getElementById("projPhone").value.trim();
    const notes = document.getElementById("projNotes").value.trim();

    if (editingProjectId) {
      const updatePayload = { title, client_name, client_phone, notes };
      const { error } = await supabase.from("projects").update(updatePayload).eq("id", editingProjectId);
      if (error) return showMsg("خطأ في تحديث المشروع: " + error.message, true);
      await logAudit(sessionCtx.profile, "تعديل مشروع", "projects", editingProjectId, updatePayload);
      editingProjectId = null;
      e.target.reset();
      switchView("list");
      showMsg("تم تحديث بيانات المشروع بنجاح.");
      await refreshAll();
      return;
    }

    let finalCode = code;
    if (!finalCode || finalCode === "جاري التوليد...") {
      const { data: rpcCode, error: rpcErr } = await supabase.rpc("next_project_code");
      if (rpcErr || !rpcCode) return showMsg("تعذر توليد كود المشروع تلقائياً.", true);
      finalCode = rpcCode;
    }

    const payload = {
      code: finalCode,
      title,
      client_name,
      client_phone,
      notes,
      created_by: sessionCtx.profile.id,
    };
    const { data, error } = await supabase.from("projects").insert(payload).select().single();
    if (error) return showMsg("خطأ في إضافة المشروع: " + error.message, true);
    await logAudit(sessionCtx.profile, "إضافة مشروع", "projects", data.id, payload);
    e.target.reset();
    switchView("list");
    showMsg(`تم إضافة المشروع بنجاح بكود (${finalCode}).`);
    await refreshAll();
  });

  document.getElementById("projSearch").addEventListener("input", renderProjectsTable);
}

async function refreshAll() {
  const [{ data: p }, { data: w }, { data: pay }, { data: mov }] = await Promise.all([
    supabase.from("projects").select("*").order("created_at", { ascending: false }),
    supabase.from("work_orders").select("*"),
    supabase.from("project_payments").select("*").order("due_date", { ascending: true }),
    supabase.from("inventory_movements").select("*").eq("movement_type", "out"),
  ]);
  allProjects = p || [];
  allWOs = w || [];
  allPayments = pay || [];
  allInvMovs = mov || [];
  renderProjectsTable();
}

function computeProjectMetrics(proj) {
  const wos = allWOs.filter((w) => w.project_id === proj.id);
  const woIds = new Set(wos.map((w) => w.id));
  const totalWO = wos.reduce((s, w) => s + Number(w.total_price || 0), 0);

  const pays = allPayments.filter((x) => x.project_id === proj.id);
  const collected = pays
    .filter((x) => x.payment_type === "paid" || Boolean(x.paid_at))
    .reduce((s, x) => s + Number(x.amount || 0), 0);

  const remaining = Math.max(0, totalWO - collected);
  const matCost = allInvMovs
    .filter((m) => m.project_id === proj.id || woIds.has(m.work_order_id))
    .reduce((s, m) => s + Number(m.total_cost || 0), 0);

  return { woCount: wos.length, totalWO, collected, remaining, matCost, wos, pays };
}

function renderProjectsTable() {
  const q = document.getElementById("projSearch").value.trim().toLowerCase();
  const tbody = document.getElementById("projectsBody");

  const filtered = allProjects.filter((p) =>
    !q || p.code.toLowerCase().includes(q) || p.title.toLowerCase().includes(q) || p.client_name.toLowerCase().includes(q)
  );

  tbody.innerHTML = filtered.map((p) => {
    const m = computeProjectMetrics(p);
    const lockBadge = p.is_locked ? `<span class="badge badge-danger">مقفل</span>` : `<span class="badge badge-success">نشط</span>`;
    return `
      <tr>
        <td class="ltr-code" style="font-weight:700;">${p.code}</td>
        <td>
          <div style="font-weight:700;">${p.title}</div>
          <div style="font-size:0.82rem;color:var(--muted);">${p.client_name}</div>
        </td>
        <td>${m.woCount}</td>
        <td>${formatMoney(m.totalWO)}</td>
        <td style="color:var(--success);font-weight:700;">${formatMoney(m.collected)}</td>
        <td style="color:var(--primary);font-weight:700;">${formatMoney(m.remaining)}</td>
        <td>${formatMoney(m.matCost)}</td>
        <td>${lockBadge}</td>
        <td style="display:flex;gap:6px;flex-wrap:wrap;">
          <button class="btn btn-ghost btn-sm" onclick="window.__openProject('${p.id}')">التفاصيل والدفعات</button>
          <button class="btn btn-ghost btn-sm" onclick="window.__editProject('${p.id}')">تعديل</button>
          ${sessionCtx.profile.role === "owner" ? `<button class="btn btn-warning btn-sm" onclick="window.__toggleLock('${p.id}', ${!p.is_locked})">${p.is_locked ? "فك القفل" : "قفل المشروع"}</button>` : ""}
          ${sessionCtx.profile.role === "owner" ? `<button class="btn btn-danger btn-sm" onclick="window.__deleteProject('${p.id}')">حذف</button>` : ""}
        </td>
      </tr>
    `;
  }).join("") || `<tr><td colspan="9" style="color:var(--muted);">لا توجد مشاريع مطابقة.</td></tr>`;
}

window.__editProject = (projectId) => {
  openEditProjectView(projectId);
};

window.__deleteProject = async (projectId) => {
  const proj = allProjects.find((x) => x.id === projectId);
  if (!proj) return;

  const linkedWOs = allWOs.filter((w) => w.project_id === projectId);
  if (linkedWOs.length > 0) {
    return showMsg(`لا يمكن حذف المشروع (${proj.code}) لوجود ${linkedWOs.length} أمر شغل مرتبط به.`, true);
  }

  const ok = window.confirm(`تأكيد حذف المشروع (${proj.code} — ${proj.title})؟ سيتم إلغاء كوده نهائياً.`);
  if (!ok) return;

  const { error } = await supabase.from("projects").delete().eq("id", projectId);
  if (error) {
    if (error.code === "23503") {
      return showMsg("لا يمكن حذف المشروع لوجود أوامر شغل مرتبطة به.", true);
    }
    return showMsg("خطأ في حذف المشروع: " + error.message, true);
  }

  await logAudit(sessionCtx.profile, "حذف مشروع", "projects", projectId, { code: proj.code, title: proj.title });
  showMsg(`تم حذف المشروع (${proj.code}) بنجاح.`);
  await refreshAll();
};

window.__toggleLock = async (projectId, nextLock) => {
  const { error } = await supabase.from("projects").update({ is_locked: nextLock, status: nextLock ? "archived" : "active" }).eq("id", projectId);
  if (error) return showMsg(error.message, true);
  await logAudit(sessionCtx.profile, nextLock ? "قفل وأرشفة مشروع" : "فك قفل مشروع", "projects", projectId);
  await refreshAll();
};

window.__openProject = (projectId) => {
  const proj = allProjects.find((x) => x.id === projectId);
  if (!proj) return;
  const m = computeProjectMetrics(proj);
  const panel = document.getElementById("projectDetailsView");
  if (!panel) return;
  switchView("details");

  panel.innerHTML = `
    <div class="panel">
      <div class="panel-header" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
        <h3 class="panel-title">تفاصيل المشروع: <span class="ltr-code">${proj.code}</span> — ${proj.title}</h3>
        <button id="backFromDetailsBtn" class="btn btn-ghost btn-sm" type="button">رجوع إلى القائمة</button>
      </div>

      <div class="grid-cards" style="margin-bottom:16px;">
        <div class="stat-card"><div class="stat-label">إجمالي أوامر الشغل</div><div class="stat-value">${formatMoney(m.totalWO)}</div></div>
        <div class="stat-card"><div class="stat-label">المحصّل فعليًا</div><div class="stat-value" style="color:var(--success);">${formatMoney(m.collected)}</div></div>
        <div class="stat-card"><div class="stat-label">المتبقي على العميل</div><div class="stat-value" style="color:var(--primary);">${formatMoney(m.remaining)}</div></div>
        <div class="stat-card"><div class="stat-label">تكلفة الخامات</div><div class="stat-value" style="color:var(--warning);">${formatMoney(m.matCost)}</div></div>
      </div>

      <form id="addPaymentForm" class="form-grid" style="margin-bottom:18px;">
        <div class="form-group">
          <label>المبلغ</label>
          <input id="payAmount" type="number" step="0.01" min="0.01" required />
        </div>
        <div class="form-group">
          <label>النوع</label>
          <select id="payType">
            <option value="paid">تحصيل دفعة الآن (يضاف للخزنة)</option>
            <option value="scheduled">قسط / دفعة مجدولة مستحقة</option>
          </select>
        </div>
        <div class="form-group">
          <label>تاريخ الاستحقاق</label>
          <input id="payDueDate" type="date" value="${todayISO()}" required />
        </div>
        <div class="form-group">
          <label>ملاحظة</label>
          <input id="payNotes" placeholder="مثال: دفعة تحت الحساب" />
        </div>
        <div style="display:flex;align-items:flex-end;">
          <button type="submit" class="btn btn-success">تسجيل</button>
        </div>
      </form>

      <h4 style="margin:0 0 10px;">سجل الدفعات ومواعيد الاستحقاق</h4>
      <div class="table-wrap" style="margin-bottom:18px;">
        <table>
          <thead><tr><th>المبلغ</th><th>الحالة</th><th>تاريخ الاستحقاق</th><th>ملاحظات</th><th>إجراء</th></tr></thead>
          <tbody>
${m.pays.map((x) => {
            const isPaid = x.payment_type === "paid" || Boolean(x.paid_at);
            return `
              <tr>
                <td>${formatMoney(x.amount)}</td>
                <td><span class="badge ${isPaid ? "badge-success" : "badge-warning"}">${isPaid ? "محصّل" : "مستحق"}</span></td>
                <td class="ltr-code">${x.due_date || "-"}</td>
                <td>${x.notes || "-"}</td>
                <td>${!isPaid ? `<button class="btn btn-primary btn-sm" onclick="window.__collectPayment('${x.id}', '${proj.id}', ${x.amount})">تحصيل الآن</button>` : "-"}</td>
              </tr>
            `;
          }).join("") || `<tr><td colspan="5" style="color:var(--muted);">لا توجد دفعات مسجلة.</td></tr>`}
        </tbody>
      </table>
    </div>

    <h4 style="margin:0 0 10px;">أوامر الشغل التابعة للمشروع</h4>
    <div class="table-wrap">
      <table>
        <thead><tr><th>رقم الأمر</th><th>البند</th><th>السعر</th><th>الحالة</th><th>طباعة</th></tr></thead>
        <tbody>
          ${m.wos.map((w) => `
            <tr>
              <td class="ltr-code">${w.wo_number}</td>
              <td>${w.item_name}</td>
              <td>${formatMoney(w.total_price)}</td>
              <td><span class="badge badge-info">${w.status}</span></td>
              <td><a class="btn btn-ghost btn-sm" href="work-order-print.html?id=${w.id}">طباعة A4</a></td>
            </tr>
          `).join("") || `<tr><td colspan="5" style="color:var(--muted);">لا توجد أوامر شغل على هذا المشروع.</td></tr>`}
        </tbody>
      </table>
    </div>
  `;

  document.getElementById("backFromDetailsBtn")?.addEventListener("click", () => switchView("list"));

  document.getElementById("addPaymentForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const amount = Number(document.getElementById("payAmount").value);
    const paymentType = document.getElementById("payType").value;
    const dueDate = document.getElementById("payDueDate").value;
    const notes = document.getElementById("payNotes").value.trim() || `دفعة مشروع ${proj.code}`;

    const isPaidNow = paymentType === "paid";
    const { error } = await supabase.from("project_payments").insert({
      project_id: proj.id,
      amount,
      payment_type: paymentType,
      due_date: dueDate,
      paid_at: isPaidNow ? new Date().toISOString() : null,
      notes,
      created_by: sessionCtx.profile.id,
    });
    if (error) return showMsg(error.message, true);

    if (isPaidNow) {
      await supabase.from("treasury_transactions").insert({
        direction: "in",
        category: "client_payment",
        amount,
        description: `تحصيل من العميل (${proj.client_name}) — ${notes}`,
        project_id: proj.id,
        created_by: sessionCtx.profile.id,
      });
    }

    await logAudit(sessionCtx.profile, "تسجيل دفعة مشروع", "project_payments", proj.id, { amount, paymentType });
    showMsg("تم تسجيل الدفعة وتحديث الخزنة.");
    await refreshAll();
    window.__openProject(proj.id);
  });
};

window.__collectPayment = async (paymentId, projectId, amount) => {
  const proj = allProjects.find((x) => x.id === projectId);
  await supabase.from("project_payments").update({ payment_type: "paid", paid_at: new Date().toISOString() }).eq("id", paymentId);
  await supabase.from("treasury_transactions").insert({
    direction: "in",
    category: "client_payment",
    amount: Number(amount),
    description: `تحصيل قسط مستحق لمشروع ${proj ? proj.code : ""}`,
    project_id: projectId,
    created_by: sessionCtx.profile.id,
  });
  await logAudit(sessionCtx.profile, "تحصيل دفعة مستحقة", "project_payments", paymentId, { amount });
  await refreshAll();
  window.__openProject(projectId);
};
