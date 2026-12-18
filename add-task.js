import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";

const ctx = await initSession({
  allowedRoles: ["owner", "accounting", "technician", "warehouse"],
  pageTitle: "إضافة مهمة",
});

const profile = ctx?.profile || null;
const params = new URLSearchParams(window.location.search);
const woId = params.get("wo_id") || "";
const editId = params.get("id") || "";

const msgBox = document.getElementById("addTaskMsg");
const form = document.getElementById("addTaskForm");
const titleInput = document.getElementById("taskTitle");
const assignedSelect = document.getElementById("taskAssignedTo");
const notesInput = document.getElementById("taskNotes");
const saveBtn = document.getElementById("saveTaskBtn");
const formTitle = document.getElementById("taskFormTitle");
const backBtn = document.getElementById("backTaskBtn");
const cancelBtn = document.getElementById("cancelTaskBtn");

function showMsg(text, isErr = false) {
  if (!msgBox) return;
  msgBox.textContent = text;
  msgBox.className = `alert-box ${isErr ? "alert-error" : "alert-ok"}`;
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

function getReturnUrl(targetWoId = woId) {
  return targetWoId
    ? `./work-order-tasks.html?id=${encodeURIComponent(targetWoId)}`
    : "./tasks.html";
}

if (profile) {
  const returnUrl = getReturnUrl();
  if (backBtn) backBtn.href = returnUrl;
  if (cancelBtn) cancelBtn.href = returnUrl;

  await loadEmployees();
  if (editId) await loadExistingTask();

  form?.addEventListener("submit", handleSubmit);
}

async function loadEmployees() {
  const { data = [] } = await supabase
    .from("profiles")
    .select("id, full_name")
    .order("full_name", { ascending: true });

  if (!assignedSelect) return;
  assignedSelect.innerHTML =
    `<option value="">الكل / أي موظف</option>` +
    (data || [])
      .map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.full_name || "-")}</option>`)
      .join("");
}

async function loadExistingTask() {
  const { data, error } = await supabase
    .from("work_order_tasks")
    .select("*")
    .eq("id", editId)
    .maybeSingle();

  if (error || !data) {
    showMsg("تعذر تحميل بيانات المهمة للتعديل.", true);
    return;
  }

  if (formTitle) formTitle.textContent = "تعديل المهمة";
  if (saveBtn) saveBtn.textContent = "حفظ التعديلات";
  if (titleInput) titleInput.value = data.title || "";
  if (assignedSelect) assignedSelect.value = data.assigned_to || "";
  if (notesInput) notesInput.value = data.notes || "";

  const returnUrl = getReturnUrl(data.work_order_id || woId);
  if (backBtn) backBtn.href = returnUrl;
  if (cancelBtn) cancelBtn.href = returnUrl;
}

async function handleSubmit(e) {
  e.preventDefault();
  if (!profile) return;

  const title = titleInput?.value.trim() || "";
  const assignedTo = assignedSelect?.value || null;
  const notes = notesInput?.value.trim() || null;

  if (!title) {
    showMsg("برجاء إدخال عنوان المهمة.", true);
    return;
  }

  if (saveBtn) saveBtn.disabled = true;

  try {
    if (editId) {
      const { data: updated, error } = await supabase
        .from("work_order_tasks")
        .update({
          title,
          assigned_to: assignedTo,
          notes,
        })
        .eq("id", editId)
        .select()
        .single();

      if (error) throw error;

      await logAudit(profile, "تعديل مهمة", "work_order_tasks", editId, { title });
      window.location.href = getReturnUrl(updated?.work_order_id || woId);
    } else {
      const { data: created, error } = await supabase
        .from("work_order_tasks")
        .insert({
          work_order_id: woId || null,
          title,
          assigned_to: assignedTo,
          notes,
          created_by: profile.id,
        })
        .select()
        .single();

      if (error) throw error;

      await logAudit(profile, "إضافة مهمة", "work_order_tasks", created.id, {
        work_order_id: woId || null,
        title,
      });
      window.location.href = getReturnUrl(woId);
    }
  } catch (err) {
    showMsg(err.message || "حدث خطأ أثناء حفظ المهمة.", true);
    if (saveBtn) saveBtn.disabled = false;
  }
}
