import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";

const ctx = await initSession({
  allowedRoles: ["owner", "accounting", "technician", "warehouse"],
  pageTitle: "المهام",
});

const profile = ctx?.profile || null;
const isOwner = profile?.role === "owner";

const params = new URLSearchParams(window.location.search);
const initialWoId = params.get("wo_id") || "";

let allTasks = [];
let workOrdersMap = {};
let profilesList = [];
let profilesMap = {};

const msgBox = document.getElementById("tasksMsg");
const addForm = document.getElementById("addTaskForm");
const taskWoSelect = document.getElementById("taskWorkOrder");
const taskAssigneeSelect = document.getElementById("taskAssignee");
const filterWoSelect = document.getElementById("filterWoSelect");
const filterStatusSelect = document.getElementById("filterStatusSelect");
const tableWrap = document.getElementById("tasksTableWrap");

function showMsg(text, type = "info") {
  if (!msgBox) return;
  msgBox.textContent = text;
  msgBox.className = `alert-box alert-${type}`;
  msgBox.style.display = "block";
}

if (profile) {
  await loadMeta();
  await loadTasks();
}

async function loadMeta() {
  const [{ data: wos = [] }, { data: profs = [] }] = await Promise.all([
    supabase.from("work_orders").select("id, wo_number, item_name").order("created_at", { ascending: false }),
    supabase.from("profiles").select("id, full_name, role").order("full_name"),
  ]);

  workOrdersMap = Object.fromEntries((wos || []).map((w) => [w.id, w]));
  profilesList = profs || [];
  profilesMap = Object.fromEntries(profilesList.map((p) => [p.id, p.full_name]));

  const woOptions = (wos || [])
    .map((w) => `<option value="${w.id}">${w.wo_number || "أمر شغل"} — ${w.item_name || ""}</option>`)
    .join("");

  taskWoSelect.innerHTML = `<option value="">مهمة عامة / بدون أمر شغل</option>${woOptions}`;
  filterWoSelect.innerHTML = `<option value="">كل أوامر الشغل</option>${woOptions}`;

  if (initialWoId) {
    taskWoSelect.value = initialWoId;
    filterWoSelect.value = initialWoId;
  }

  taskAssigneeSelect.innerHTML = `<option value="">أي موظف / الفريق</option>` +
    profilesList.map((p) => `<option value="${p.id}">${p.full_name}</option>`).join("");
}

async function loadTasks() {
  const { data, error } = await supabase
    .from("work_order_tasks")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    showMsg("تعذر تحميل المهام: " + error.message, "error");
    return;
  }

  allTasks = data || [];
  renderTasksTable();
}

function renderTasksTable() {
  const woFilter = filterWoSelect.value;
  const statusFilter = filterStatusSelect.value;

  const filtered = allTasks.filter((t) => {
    if (woFilter && t.work_order_id !== woFilter) return false;
    if (statusFilter === "done" && !t.is_done) return false;
    if (statusFilter === "pending" && t.is_done) return false;
    return true;
  });

  if (!filtered.length) {
    tableWrap.innerHTML = `<p style="padding:16px;color:var(--muted);">لا توجد مهام مطابقة.</p>`;
    return;
  }

  const rowsHtml = filtered
    .map((t) => {
      const wo = t.work_order_id ? workOrdersMap[t.work_order_id] : null;
      const woLabel = wo
        ? `<span class="ltr-code">${wo.wo_number || ""}</span> — ${wo.item_name || ""}`
        : "عامة";
      const assignedLabel = t.assigned_to ? (profilesMap[t.assigned_to] || "-") : "الكل";
      const statusBadge = t.is_done
        ? `<span class="badge badge-success">تم التنفيذ</span>`
        : `<span class="badge badge-warning">قيد التنفيذ</span>`;

      const executorText = t.is_done
        ? `${t.done_by_name || profilesMap[t.done_by] || "موظف"}${
            t.done_at ? ` <span class="ltr-code" style="font-size:0.78rem;color:var(--muted);">(${new Date(t.done_at).toLocaleString("ar-EG")})</span>` : ""
          }`
        : `<span style="color:var(--muted);">لم يُنفّذ بعد</span>`;

      const actionBtn = t.is_done
        ? `<button type="button" class="btn btn-ghost btn-sm toggle-task-btn" data-id="${t.id}" data-done="0">إلغاء الإنجاز</button>`
        : `<button type="button" class="btn btn-primary btn-sm toggle-task-btn" data-id="${t.id}" data-done="1">✓ تم تنفيذ المهمة</button>`;

      const deleteBtn = isOwner
        ? `<button type="button" class="btn btn-danger btn-sm del-task-btn" data-id="${t.id}">حذف</button>`
        : "";

      return `
        <tr>
          <td>
            <div style="font-weight:700;">${t.title}</div>
            ${t.notes ? `<div style="font-size:0.82rem;color:var(--muted);">${t.notes}</div>` : ""}
          </td>
          <td>${woLabel}</td>
          <td>${assignedLabel}</td>
          <td>${statusBadge}</td>
          <td>${executorText}</td>
          <td style="display:flex;gap:6px;flex-wrap:wrap;">
            ${actionBtn}
            ${deleteBtn}
          </td>
        </tr>
      `;
    })
    .join("");

  tableWrap.innerHTML = `
    <div class="table-responsive">
      <table class="data-table">
        <thead>
          <tr>
            <th>المهمة</th>
            <th>أمر الشغل</th>
            <th>المكلف</th>
            <th>الحالة</th>
            <th>الذي نفّذ المهمة</th>
            <th>الإجراءات</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
  `;

  tableWrap.querySelectorAll(".toggle-task-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.id;
      const nextDone = btn.dataset.done === "1";
      const payload = nextDone
        ? {
            is_done: true,
            done_by: profile?.id || null,
            done_by_name: profile?.full_name || "",
            done_at: new Date().toISOString(),
          }
        : {
            is_done: false,
            done_by: null,
            done_by_name: null,
            done_at: null,
          };

      const { error } = await supabase.from("work_order_tasks").update(payload).eq("id", id);
      if (error) {
        showMsg("تعذر تحديث حالة المهمة: " + error.message, "error");
        return;
      }

      await logAudit(profile, nextDone ? "complete_task" : "reopen_task", "work_order_tasks", id, {
        actor_name: profile?.full_name,
      });

      await loadTasks();
    });
  });

  tableWrap.querySelectorAll(".del-task-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.id;
      const { error } = await supabase.from("work_order_tasks").delete().eq("id", id);
      if (error) {
        showMsg("تعذر حذف المهمة: " + error.message, "error");
        return;
      }
      await loadTasks();
    });
  });
}

addForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const title = document.getElementById("taskTitle").value.trim();
  const workOrderId = taskWoSelect.value || null;
  const assignedTo = taskAssigneeSelect.value || null;
  const notes = document.getElementById("taskNotes").value.trim() || null;

  if (!title) return;

  const { error } = await supabase.from("work_order_tasks").insert({
    title,
    work_order_id: workOrderId,
    assigned_to: assignedTo,
    notes,
    created_by: profile?.id || null,
  });

  if (error) {
    showMsg("تعذر إضافة المهمة: " + error.message, "error");
    return;
  }

  document.getElementById("taskTitle").value = "";
  document.getElementById("taskNotes").value = "";
  showMsg("تمت إضافة المهمة بنجاح.", "success");
  await loadTasks();
});

filterWoSelect?.addEventListener("change", renderTasksTable);
filterStatusSelect?.addEventListener("change", renderTasksTable);
