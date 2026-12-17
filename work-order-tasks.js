import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";

const ctx = await initSession({
  allowedRoles: ["owner", "accounting", "technician", "warehouse"],
  pageTitle: "مهام أمر الشغل",
});

const profile = ctx?.profile || null;
const isOwner = profile?.role === "owner";

const params = new URLSearchParams(window.location.search);
const woId = params.get("id") || "";

const msgBox = document.getElementById("woTasksMsg");
const woTitleEl = document.getElementById("woTitle");
const woMetaEl = document.getElementById("woMeta");
const addTaskLink = document.getElementById("addTaskLink");
const wrap = document.getElementById("woTasksWrap");

let tasks = [];
let profilesMap = {};

function showMsg(text, isErr = false) {
  if (!msgBox) return;
  msgBox.textContent = text;
  msgBox.className = `alert-box ${isErr ? "alert-error" : "alert-ok"}`;
  msgBox.style.display = "block";
}

if (!woId) {
  showMsg("رقم أمر الشغل غير موجود.", true);
  if (wrap) wrap.innerHTML = "";
} else if (profile) {
  if (addTaskLink) addTaskLink.href = `./add-task.html?wo_id=${encodeURIComponent(woId)}`;
  await loadData();
}

async function loadData() {
  const [{ data: wo, error: woErr }, { data: profs = [] }] = await Promise.all([
    supabase.from("work_orders").select("*").eq("id", woId).maybeSingle(),
    supabase.from("profiles").select("id, full_name"),
  ]);

  if (woErr || !wo) {
    showMsg("تعذر العثور على أمر الشغل.", true);
    return;
  }

  profilesMap = Object.fromEntries((profs || []).map((p) => [p.id, p.full_name]));

  if (woTitleEl) {
    woTitleEl.textContent = `مهام الأمر: ${wo.wo_number || "-"}`;
  }
  if (woMetaEl) {
    woMetaEl.textContent = `البند: ${wo.item_name || "-"}`;
  }

  await loadTasks();
}

async function loadTasks() {
  const { data, error } = await supabase
    .from("work_order_tasks")
    .select("*")
    .eq("work_order_id", woId)
    .order("created_at", { ascending: false });

  if (error) {
    showMsg("تعذر تحميل المهام: " + error.message, true);
    return;
  }

  tasks = data || [];
  renderTable();
}

function renderTable() {
  if (!wrap) return;

  if (!tasks.length) {
    wrap.innerHTML = `<p style="padding:18px;text-align:center;color:var(--muted);">لا توجد مهام مضافة لأمر الشغل ده حتى الآن.</p>`;
    return;
  }

  const rowsHtml = tasks.map((t) => {
    const statusBadge = t.is_done
      ? `<span class="badge badge-success">تم التنفيذ</span>`
      : `<span class="badge badge-warning">قيد التنفيذ</span>`;

    const executorText = t.is_done
      ? `${t.done_by_name || profilesMap[t.done_by] || "موظف"}${
          t.done_at ? ` <span class="ltr-code" style="font-size:0.78rem;color:var(--muted);">(${new Date(t.done_at).toLocaleString("ar-EG")})</span>` : ""
        }`
      : `<span style="color:var(--muted);">لم يُنفّذ بعد</span>`;

    const assignedLabel = t.assigned_to ? (profilesMap[t.assigned_to] || "-") : "الكل";

    const actionBtn = t.is_done
      ? `<button type="button" class="btn btn-ghost btn-sm toggle-btn" data-id="${t.id}" data-done="0">إلغاء</button>`
      : `<button type="button" class="btn btn-primary btn-sm toggle-btn" data-id="${t.id}" data-done="1">✓ تم</button>`;

    const deleteBtn = isOwner
      ? `<button type="button" class="btn btn-danger btn-sm del-btn" data-id="${t.id}">حذف</button>`
      : "";

    return `
      <tr>
        <td>
          <div style="font-weight:700;">${t.title}</div>
          ${t.notes ? `<div style="font-size:0.82rem;color:var(--muted);">${t.notes}</div>` : ""}
        </td>
        <td>${assignedLabel}</td>
        <td>${statusBadge}</td>
        <td>${executorText}</td>
        <td>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${actionBtn}
            ${deleteBtn}
          </div>
        </td>
      </tr>
    `;
  }).join("");

  wrap.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>المهمة</th>
            <th>المكلف</th>
            <th>الحالة</th>
            <th>الذي نفّذ المهمة</th>
            <th>الإجراء</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
  `;

  wrap.querySelectorAll(".toggle-btn").forEach((btn) => {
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
      if (error) return showMsg("تعذر تحديث المهمة: " + error.message, true);

      await logAudit(profile, nextDone ? "تنفيذ مهمة أمر شغل" : "إلغاء تنفيذ مهمة", "work_order_tasks", id, {
        work_order_id: woId,
        actor_name: profile?.full_name,
      });

      await loadTasks();
    });
  });

  wrap.querySelectorAll(".del-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.id;
      if (!confirm("هل أنت متأكد من حذف المهمة؟")) return;
      const { error } = await supabase.from("work_order_tasks").delete().eq("id", id);
      if (error) return showMsg("تعذر حذف المهمة: " + error.message, true);
      await loadTasks();
    });
  });
}
