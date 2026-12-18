import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";
import { DEPT_LABELS } from "./formatters.js";

const ctx = await initSession({
  allowedRoles: ["owner"],
  pageTitle: "المستخدمين",
});

let usersList = [];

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
  await loadUsers();
}

function showMsg(text, isErr = false) {
  const el = document.getElementById("uaMsg");
  if (!el) return;
  el.textContent = text;
  el.className = `alert-box ${isErr ? "alert-error" : "alert-ok"}`;
  el.style.display = "block";
}

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderPermissionsMatrix() {
  const tbody = document.getElementById("permsMatrixBody");
  if (!tbody) return;
  tbody.innerHTML = PERM_SECTIONS.map(
    (sec) => `
    <tr>
      <td><strong>${escapeHtml(sec.label)}</strong></td>
      <td><input type="checkbox" data-perm="${sec.key}:view" style="width:auto;" /></td>
      <td><input type="checkbox" data-perm="${sec.key}:edit" style="width:auto;" /></td>
      <td><input type="checkbox" data-perm="${sec.key}:delete" style="width:auto;" /></td>
    </tr>
  `
  ).join("");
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
  if (btn) btn.disabled = true;

  try {
    const fullName = document.getElementById("empName")?.value.trim() || "";
    const phone = document.getElementById("empPhone")?.value.trim() || "";
    const password = document.getElementById("empPassword")?.value || "";
    const department = document.getElementById("empDept")?.value || "general";
    const permissions = collectPermissions();

    if (!fullName || !phone || !password) {
      throw new Error("برجاء إدخال اسم الموظف والرقم وكلمة المرور.");
    }

    const exists = usersList.some((u) => String(u.phone || "").trim() === phone);
    if (exists) {
      throw new Error("رقم التليفون مسجل بالفعل لموظف آخر.");
    }

    const role = department === "accounting" ? "accounting" : "technician";
    const userId =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;

    const profilePayload = {
      id: userId,
      full_name: fullName,
      phone,
      password,
      role,
      department,
      permissions,
      is_active: true,
    };

    const { data: savedProf, error: profErr } = await supabase
      .from("profiles")
      .insert(profilePayload)
      .select()
      .single();

    if (profErr) throw profErr;

    await logAudit(
      ctx.profile,
      "إضافة موظف",
      "profiles",
      savedProf?.id || userId,
      {
        full_name: fullName,
        phone,
        department,
      }
    );

    showMsg("تم إضافة الموظف وحفظ صلاحياته بنجاح، ويمكنه تسجيل الدخول الآن.");
    document.getElementById("userForm")?.reset();
    const panel = document.getElementById("createUserPanel");
    if (panel) panel.style.display = "none";
    await loadUsers();
  } catch (err) {
    showMsg(err.message || "حدث خطأ أثناء إضافة الموظف", true);
  } finally {
    if (btn) btn.disabled = false;
  }
}

window.__toggleUserActive = async (userId, currentActive, fullName) => {
  if (!userId) return;
  const nextActive = !currentActive;
  const { error } = await supabase
    .from("profiles")
    .update({ is_active: nextActive })
    .eq("id", userId);
  if (error) return showMsg(error.message, true);

  await logAudit(
    ctx.profile,
    nextActive ? "تفعيل حساب موظف" : "إيقاف حساب موظف",
    "profiles",
    userId,
    {
      full_name: fullName,
      is_active: nextActive,
    }
  );
  showMsg(nextActive ? "تم تفعيل الحساب." : "تم إيقاف الحساب.");
  await loadUsers();
};

window.__deleteUserProfile = async (userId, fullName) => {
  if (!userId) return;
  if (userId === ctx.profile?.id) {
    return showMsg("لا يمكنك حذف حسابك الحالي.", true);
  }
  if (!confirm(`هل أنت متأكد من حذف الموظف (${fullName})؟`)) return;

  const { error } = await supabase.from("profiles").delete().eq("id", userId);
  if (error) return showMsg(error.message, true);

  await logAudit(ctx.profile, "حذف حساب موظف", "profiles", userId, {
    full_name: fullName,
  });
  showMsg("تم حذف الموظف.");
  await loadUsers();
};

async function loadUsers() {
  const { data: prf, error } = await supabase
    .from("profiles")
    .select("*")
    .order("full_name", { ascending: true });

  if (error) {
    showMsg(error.message, true);
    usersList = [];
  } else {
    usersList = prf || [];
  }
  renderUsersTable();
}

function renderUsersTable() {
  const wrap = document.getElementById("usersTableWrap");
  if (!wrap) return;

  const rowsHtml = usersList.length
    ? usersList
        .map((u) => {
          const active = u.is_active !== false;
          const jsId = JSON.stringify(String(u.id || ""));
          const jsName = JSON.stringify(String(u.full_name || ""));
          return `
          <tr>
            <td><strong>${escapeHtml(u.full_name || "-")}</strong></td>
            <td class="ltr-code">${escapeHtml(u.phone || "-")}</td>
            <td>${escapeHtml(ROLE_LABELS[u.role] || u.role || "-")}</td>
            <td>${escapeHtml(DEPT_LABELS[u.department] || u.department || "-")}</td>
            <td><span class="badge ${active ? "badge-success" : "badge-muted"}">${active ? "نشط" : "متوقف"}</span></td>
            <td>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="btn btn-ghost btn-sm" onclick='window.__toggleUserActive(${jsId}, ${Boolean(active)}, ${jsName})'>${active ? "إيقاف" : "تفعيل"}</button>
                <button type="button" class="btn btn-danger btn-sm" onclick='window.__deleteUserProfile(${jsId}, ${jsName})'>حذف</button>
              </div>
            </td>
          </tr>
        `;
        })
        .join("")
    : `
      <tr>
        <td colspan="6" style="text-align:center;color:var(--muted);padding:18px;">لا يوجد مستخدمون مسجلون.</td>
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
            <th>الإجراءات</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
    </div>
  `;
}
