import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";

const ctx = await initSession({
  allowedRoles: ["owner", "accounting", "technician", "warehouse"],
  pageTitle: "المهام",
});

const profile = ctx?.profile || null;
const isOwner = profile?.role === "owner";

let allTasks = [];
let workOrdersMap = {};
let profilesMap = {};

const msgBox = document.getElementById("tasksMsg");
const tableWrap = document.getElementById("tasksTableWrap");

function showMsg(text, type = "info") {
  if (!msgBox) return;
  msgBox.textContent = text;
  msgBox.className = `alert-box alert-${type}`;
  msgBox.style.display = "block";
}

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

if (profile) {
  await loadMeta();
  await loadTasks();
}

async function loadMeta() {
  const [{ data: wos = [] }, { data: profs = [] }] = await Promise.all([
    supabase.from("work_orders").select("id, wo_number, item_name").order("created_at", { ascending: false }),
    supabase.from("profiles").select("id, full_name").order("full_name"),
  ]);

  workOrdersMap = Object.fromEntries((wos || []).map((w) => [w.id, w]));
  profilesMap = Object.fromEntries((profs || []).map((p) => [p.id, p.full_name]));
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
  if (!allTasks.length) {
    tableWrap.innerHTML = `<p style="padding:16px;color:var(--muted);">لا توجد مهام مضافة حتى الآن.</p>`;
    return;
  }

  const rowsHtml = allTasks
    .map((t) => {
      const wo = t.work_order_id ? workOrdersMap[t.work_order_id] : null;
      const woLabel = wo
        ? `<span class="ltr-code">${escapeHtml(wo.wo_number || "")}</span> — ${escapeHtml(wo.item_name || "")}`
        : "عامة";
      const assignedLabel = escapeHtml(t.assigned_to ? profilesMap[t.assigned_to] || "-" : "الكل");
      const statusBadge = t.is_done
        ? `<span class="badge badge-success">تم التنفيذ</span>`
        : `<span class="badge badge-warning">قيد التنفيذ</span>`;

      const executorText = t.is_done
        ? `${escapeHtml(t.done_by_name || profilesMap[t.done_by] || "موظف")}${
            t.done_at
              ? ` <span class="ltr-code" style="font-size:0.78rem;color:var(--muted);">(${escapeHtml(new Date(t.done_at).toLocaleString("ar-EG"))})</span>`
              : ""
          }`
        : `<span style="color:var(--muted);">لم يُنفّذ بعد</span>`;

      const actionBtn = t.is_done
        ? `<button type="button" class="btn btn-ghost btn-sm toggle-task-btn" data-id="${escapeHtml(t.id)}" data-done="0">إلغاء الإنجاز</button>`
        : `<button type="button" class="btn btn-primary btn-sm toggle-task-btn" data-id="${escapeHtml(t.id)}" data-done="1">✓ تم تنفيذ المهمة</button>`;

      const deleteBtn = isOwner
        ? `<button type="button" class="btn btn-danger btn-sm del-task-btn" data-id="${escapeHtml(t.id)}">حذف</button>`
        : "";

      return `
        <tr>
          <td>
            <div style="font-weight:700;">${escapeHtml(t.title)}</div>
            ${t.notes ? `<div style="font-size:0.82rem;color:var(--muted);">${escapeHtml(t.notes)}</div>` : ""}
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

      await logAudit(
        profile,
        nextDone ? "complete_task" : "reopen_task",
        "work_order_tasks",
        id,
        {
          actor_name: profile?.full_name,
        }
      );

      await loadTasks();
    });
  });

  tableWrap.querySelectorAll(".del-task-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.id;
      if (!confirm("هل أنت متأكد من حذف المهمة؟")) return;
      const { error } = await supabase.from("work_order_tasks").delete().eq("id", id);
      if (error) {
        showMsg("تعذر حذف المهمة: " + error.message, "error");
        return;
      }
      await logAudit(profile, "delete_task", "work_order_tasks", id, {
        actor_name: profile?.full_name,
      });
      await loadTasks();
    });
  });
}
