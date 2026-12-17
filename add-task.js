import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";

const ctx = await initSession({
  allowedRoles: ["owner", "accounting", "technician", "warehouse"],
  pageTitle: "إضافة مهمة",
});

const profile = ctx?.profile || null;
const params = new URLSearchParams(window.location.search);
const presetWoId = params.get("wo_id") || "";

const msgBox = document.getElementById("addTaskMsg");
const form = document.getElementById("addTaskForm");
const woSelect = document.getElementById("taskWorkOrder");
const assigneeSelect = document.getElementById("taskAssignee");
const backBtn = document.getElementById("backBtn");
const cancelBtn = document.getElementById("cancelBtn");

const returnUrl = presetWoId
  ? `./work-order-tasks.html?id=${encodeURIComponent(presetWoId)}`
  : `./tasks.html`;

if (backBtn) backBtn.href = returnUrl;
if (cancelBtn) cancelBtn.href = returnUrl;

function showMsg(text, isErr = false) {
  if (!msgBox) return;
  msgBox.textContent = text;
  msgBox.className = `alert-box ${isErr ? "alert-error" : "alert-ok"}`;
  msgBox.style.display = "block";
}

if (profile) {
  await loadMeta();
}

async function loadMeta() {
  const [{ data: wos = [] }, { data: profs = [] }] = await Promise.all([
    supabase.from("work_orders").select("id, wo_number, item_name").order("created_at", { ascending: false }),
    supabase.from("profiles").select("id, full_name").order("full_name"),
  ]);

  woSelect.innerHTML =
    `<option value="">مهمة عامة / بدون أمر شغل</option>` +
    (wos || [])
      .map((w) => `<option value="${w.id}">${w.wo_number || "أمر شغل"} — ${w.item_name || ""}</option>`)
      .join("");

  if (presetWoId) {
    woSelect.value = presetWoId;
  }

  assigneeSelect.innerHTML =
    `<option value="">الكل / أي موظف</option>` +
    (profs || []).map((p) => `<option value="${p.id}">${p.full_name}</option>`).join("");
}

form?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const title = document.getElementById("taskTitle").value.trim();
  const workOrderId = woSelect.value || null;
  const assignedTo = assigneeSelect.value || null;
  const notes = document.getElementById("taskNotes").value.trim() || null;

  if (!title) return;

  const { data, error } = await supabase
    .from("work_order_tasks")
    .insert({
      title,
      work_order_id: workOrderId,
      assigned_to: assignedTo,
      notes,
      created_by: profile?.id || null,
    })
    .select()
    .single();

  if (error) return showMsg("تعذر حفظ المهمة: " + error.message, true);

  await logAudit(profile, "إضافة مهمة", "work_order_tasks", data?.id || "", { title, work_order_id: workOrderId });
  window.location.href = returnUrl;
});
