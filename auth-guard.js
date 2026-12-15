// حماية الجلسة والصلاحيات وبناء القائمة الجانبية والشريط العلوي
import { supabase } from "./config.js";
import { ROLE_LABELS, DEPT_LABELS } from "./formatters.js";

const NAV_ITEMS = [
  { href: "dashboard.html", label: "الرئيسية (المالية)", roles: ["owner"] },
  { href: "clients.html", label: "العملاء", roles: ["owner", "accounting"] },
  { href: "projects.html", label: "المشاريع", roles: ["owner", "accounting"] },
  { href: "work-orders.html", label: "أوامر الشغل", roles: ["owner", "accounting", "technician"] },
  { href: "pricing.html", label: "كتالوج التسعير", roles: ["owner", "accounting"] },
  { href: "inventory.html", label: "المخزن", roles: ["owner", "accounting", "warehouse", "technician"] },
  { href: "suppliers.html", label: "الموردين", roles: ["owner", "accounting"] },
  { href: "treasury.html", label: "الخزنة", roles: ["owner", "accounting"] },
  { href: "payroll.html", label: "المرتبات الأسبوعية", roles: ["owner", "accounting"] },
  { href: "users-audit.html", label: "المستخدمين", roles: ["owner", "accounting"] },
];

export async function initSession({ allowedRoles = [], pageTitle = "" }) {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error || !session) {
    window.location.href = "index.html";
    return null;
  }

  const { data: profile, error: profErr } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", session.user.id)
    .single();

  if (profErr || !profile || !profile.is_active) {
    await supabase.auth.signOut();
    window.location.href = "index.html";
    return null;
  }

  if (allowedRoles.length > 0 && !allowedRoles.includes(profile.role)) {
    const fallback = profile.role === "owner"
      ? "dashboard.html"
      : profile.role === "warehouse"
      ? "inventory.html"
      : "work-orders.html";
    window.location.href = fallback;
    return null;
  }

  renderShell(profile, pageTitle);
  return { session, profile };
}

function renderShell(profile, pageTitle) {
  const currentPage = window.location.pathname.split("/").pop() || "dashboard.html";
  const sidebarEl = document.getElementById("sidebar");
  const topbarEl = document.getElementById("topbar");

  if (sidebarEl) {
    const linksHtml = NAV_ITEMS
      .filter((item) => item.roles.includes(profile.role))
      .map((item) => {
        const active = item.href === currentPage ? "active" : "";
        return `<li><a class="nav-link ${active}" href="${item.href}">${item.label}</a></li>`;
      })
      .join("");

    const deptText = profile.department ? ` (${DEPT_LABELS[profile.department] || profile.department})` : "";

    sidebarEl.innerHTML = `
      <div class="sidebar-brand">
        <div>
          <div class="brand-badge" style="font-size:1rem;padding:3px 10px;margin:0;">لمسة</div>
          <div style="font-size:0.78rem;color:var(--muted);margin-top:4px;">نظام الإدارة الداخلي</div>
        </div>
        <button id="closeSidebarBtn" class="btn btn-ghost btn-sm mobile-menu-btn">✕</button>
      </div>
      <ul class="nav-list">${linksHtml}</ul>
      <div class="sidebar-footer">
        <div style="font-weight:700;font-size:0.9rem;">${profile.full_name}</div>
        <div style="font-size:0.78rem;color:var(--muted);margin-bottom:10px;">
          ${ROLE_LABELS[profile.role] || profile.role}${deptText}
        </div>
        <button id="logoutBtn" class="btn btn-danger btn-sm" style="width:100%;">تسجيل الخروج</button>
      </div>
    `;

    document.getElementById("logoutBtn")?.addEventListener("click", async () => {
      await supabase.auth.signOut();
      window.location.href = "index.html";
    });

    document.getElementById("closeSidebarBtn")?.addEventListener("click", () => {
      sidebarEl.classList.remove("open");
    });
  }

  if (topbarEl) {
    topbarEl.innerHTML = `
      <div class="topbar-right">
        <button id="openSidebarBtn" class="mobile-menu-btn">☰</button>
        <h1 style="margin:0;font-size:1.15rem;font-weight:800;">${pageTitle}</h1>
      </div>
      <div style="display:flex;align-items:center;gap:10px;">
        <span class="badge badge-info ltr-code">${profile.phone}</span>
      </div>
    `;

    document.getElementById("openSidebarBtn")?.addEventListener("click", () => {
      document.getElementById("sidebar")?.classList.toggle("open");
    });
  }
}

export async function logAudit(profile, action, entityType, entityId = "", details = {}) {
  if (!profile) return;
  await supabase.from("audit_logs").insert({
    actor_id: profile.id,
    actor_name: profile.full_name,
    action,
    entity_type: entityType,
    entity_id: String(entityId || ""),
    details,
  });
}
