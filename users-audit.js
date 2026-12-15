import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";
import { DEPT_LABELS } from "./formatters.js";

const ctx = await initSession({ allowedRoles: ["owner"], pageTitle: "المستخدمين وسجل التعديلات" });
let usersList = [], auditList = [];

const ROLE_LABELS = {
  owner: "صاحب الشركة",
  accounting: "محاسبة / إدارة",
  technician: "فني / تشغيل",
};

const PERM_SECTIONS = [
  { key: "dashboard", label: "الرئيسية" },
  { key: "projects", label: "المشاريع" },
  { key: "work_orders", label: "أوامر الشغل" },
  { key: "pricing", label: "التسعير / المنتجات" },
  { key: "inventory", label: "المخزن" },
  { key: "users", label: "المستخدمين" },
];

if (ctx) {
  renderPermissionsMatrix();
  bindEvents();
  await loadAll();
}

function showMsg(text, isErr = false) {
  const el = document.getElementById("uaMsg");
  if (!el) return;
  el.textContent = text;
  el.className = `alert-box ${isErr ? "alert-error" : "alert-ok"}`;
  el.style.display = "block";
}

function renderPermissionsMatrix() {
  const tbody = document.getElementById("permsMatrixBody");
  if (!tbody) return;
  tbody.innerHTML = PERM_SECTIONS.map((sec) => `
    <tr>
      <td><strong>${sec.label}</strong></td>
      <td><input type="checkbox" data-perm="${sec.key}:view" style="width:auto;" /></td>
      <td><input type="checkbox" data-perm="${sec.key}:edit" style="width:auto;" /></td>
      <td><input type="checkbox" data-perm="${sec.key}:delete" style="width:auto;" /></td>
    </tr>
  `).join("");
}

function collectPermissions() {
  const perms = {};
  for (const sec of PERM_SECTIONS) {
    perms[sec.key] = {
      view: Boolean(document.querySelector(`input[data-perm="${sec.key}:view"]`)?.checked),
      edit: Boolean(document.querySelector(`input[data-perm="${sec.key}:edit"]`)?.checked),
      delete: Boolean(document.querySelector(`input[data-perm="${sec.key}:delete"]`)?.checked),
    };
  }
  return perms;
}

function bindEvents() {
  const panel = document.getElementById("createUserPanel");
  document.getElementById("toggleCreateUserBtn")?.addEventListener("click", () => {
    if (!panel) return;
    panel.style.display = panel.style.display === "none" ? "block" : "none";
  });
  document.getElementById("cancelCreateUserBtn")?.addEventListener("click", () => {
    document.getElementById("userForm")?.reset();
    if (panel) panel.style.display = "none";
  });
  document.getElementById("userForm")?.addEventListener("submit", createEmployeeAccount);
}

async function createEmployeeAccount(e) {
  e.preventDefault();
  const btn = document.getElementById("saveEmpBtn");
  btn.disabled = true;

  try {
    const fullName = document.getElementById("empName").value.trim();
    const phone = document.getElementById("empPhone").value.trim();
    const password = document.getElementById("empPassword").value;
    const department = document.getElementById("empDept").value;
    const permissions = collectPermissions();

    if (!fullName || !phone || !password) {
      throw new Error("برجاء إدخال اسم الموظف والرقم وكلمة المرور.");
    }

    const cleanDigits = phone.replace(/\D+/g, "") || Date.now().toString();
    const synthEmail = `${cleanDigits}@lamsa.internal`;
    const role = department === "accounting" ? "accounting" : "technician";

    const { data: authData, error: authErr } = await supabase.auth.signUp({
      email: synthEmail,
      password,
      options: { data: { full_name: fullName, phone, role, department } },
    });
    if (authErr) throw authErr;

    const userId = authData?.user?.id;
    if (userId) {
      const { error: profErr } = await supabase.from("profiles").upsert({
        id: userId,
        full_name: fullName,
        phone,
        role,
        department,
        permissions,
        is_active: true,
      });
      if (profErr) throw profErr;
    }

    await logAudit(ctx.profile, "إنشاء حساب موظف", "profiles", userId || phone, {
      full_name: fullName,
      phone,
      department,
    });

    showMsg("تم إنشاء الحساب بنجاح.");
    document.getElementById("userForm").reset();
    document.getElementById("createUserPanel").style.display = "none";
    await loadAll();
  } catch (err) {
    showMsg(err.message || "حدث خطأ أثناء إنشاء الحساب", true);
  } finally {
    btn.disabled = false;
  }
}

async function loadAll() {
  const [{ data: prf }, { data: aud }] = await Promise.all([
    supabase.from("profiles").select("*").order("full_name", { ascending: true }),
    supabase.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(50),
  ]);

  usersList = prf || [];
  auditList = aud || [];
  renderUsersTable();
  renderAuditTable();
}

function renderUsersTable() {
  const wrap = document.getElementById("usersTableWrap");
  if (!wrap) return;

  const rowsHtml = usersList.length
    ? usersList.map((u) => {
        const active = u.is_active !== false;
        return `
          <tr>
            <td><strong>${u.full_name || "-"}</strong></td>
            <td class="ltr-code">${u.phone || "-"}</td>
            <td>${ROLE_LABELS[u.role] || u.role || "-"}</td>
            <td>${DEPT_LABELS[u.department] || u.department || "-"}</td>
            <td><span class="badge ${active ? "badge-success" : "badge-muted"}">${active ? "نشط" : "متوقف"}</span></td>
          </tr>
        `;
      }).join("")
    : `
      <tr>
        <td colspan="5" style="text-align:center;color:var(--muted);padding:18px;">لا يوجد مستخدمون مسجلون.</td>
      </tr>
    `;

  wrap.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>الاسم</th>
            <th>رقم التليفون</th>
            <th>الدور</th>
            <th>القسم</th>
            <th>الحالة</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
    </div>
  `;
}

function renderAuditTable() {
  const wrap = document.getElementById("auditTableWrap");
  if (!wrap) return;

  const rowsHtml = auditList.length
    ? auditList.map((a) => `
        <tr>
          <td><strong>${a.user_name || a.actor_name || "-"}</strong></td>
          <td>${a.action || "-"}</td>
          <td class="ltr-code">${a.entity_type || a.table_name || "-"}</td>
          <td class="ltr-code">${a.created_at ? new Date(a.created_at).toLocaleString("ar-EG") : "-"}</td>
        </tr>
      `).join("")
    : `
      <tr>
        <td colspan="4" style="text-align:center;color:var(--muted);padding:18px;">لا توجد تعديلات مسجلة.</td>
      </tr>
    `;

  wrap.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>المستخدم</th>
            <th>الإجراء</th>
            <th>القسم / الجدول</th>
            <th>التاريخ</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
    </div>
  `;
}
