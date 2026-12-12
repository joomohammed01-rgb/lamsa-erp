import { supabase } from "./config.js";
import { initSession } from "./auth-guard.js";
import { ROLE_LABELS, DEPT_LABELS } from "./formatters.js";

const ctx = await initSession({ allowedRoles: ["owner", "accounting"], pageTitle: "المستخدمين وسجل التعديلات" });

if (ctx) {
  if (ctx.profile.role === "owner") {
    document.getElementById("createEmpPanel").style.display = "block";
    document.getElementById("createEmpForm").addEventListener("submit", handleCreateEmployee);
  }
  await loadUsersAndAudit();
}

function showMsg(txt, err = false) {
  const el = document.getElementById("uaMsg");
  el.textContent = txt;
  el.className = `alert-box ${err ? "alert-error" : "alert-ok"}`;
  el.style.display = "block";
}

async function handleCreateEmployee(e) {
  e.preventDefault();
  const btn = document.getElementById("createEmpBtn");
  btn.disabled = true;
  btn.textContent = "جاري الإنشاء...";

  const payload = {
    full_name: document.getElementById("empName").value.trim(),
    phone: document.getElementById("empPhone").value.trim(),
    password: document.getElementById("empPass").value,
    role: document.getElementById("empRole").value,
    department: document.getElementById("empDept").value,
  };

  const { data, error } = await supabase.functions.invoke("create-employee", { body: payload });
  btn.disabled = false;
  btn.textContent = "موافق";

  if (error || data?.error) {
    return showMsg(data?.error || error?.message || "تعذر إنشاء الحساب", true);
  }

  e.target.reset();
  showMsg("تم إنشاء الحساب بنجاح، يمكن للموظف الدخول فورًا برقم التليفون وكلمة المرور.");
  await loadUsersAndAudit();
}

async function loadUsersAndAudit() {
  const [{ data: users = [] }, { data: logs = [] }] = await Promise.all([
    supabase.from("profiles").select("*").order("created_at", { ascending: false }),
    supabase.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(100),
  ]);

  document.getElementById("usersBody").innerHTML = users.map((u) => `
    <tr>
      <td style="font-weight:700;">${u.full_name}</td>
      <td class="ltr-code">${u.phone}</td>
      <td><span class="badge badge-info">${ROLE_LABELS[u.role] || u.role}</span></td>
      <td>${u.department ? (DEPT_LABELS[u.department] || u.department) : "-"}</td>
      <td><span class="badge ${u.is_active ? "badge-success" : "badge-danger"}">${u.is_active ? "نشط" : "موقوف"}</span></td>
    </tr>
  `).join("");

  document.getElementById("auditBody").innerHTML = logs.map((l) => `
    <tr>
      <td class="ltr-code">${new Date(l.created_at).toLocaleString("ar-EG")}</td>
      <td>${l.actor_name || "-"}</td>
      <td style="font-weight:700;">${l.action}</td>
      <td><span class="badge badge-muted">${l.entity_type}</span></td>
      <td class="ltr-code" style="font-size:0.8rem;">${JSON.stringify(l.details || {})}</td>
    </tr>
  `).join("") || `<tr><td colspan="5" style="color:var(--muted);">لا توجد سجلات بعد.</td></tr>`;
}
