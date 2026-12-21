// حماية الجلسة والصلاحيات وبناء القائمة الجانبية والشريط العلوي
import { supabase } from "./config.js";

let externalRoleLabels = {};
let externalDeptLabels = {};

try {
  const fmt = await import("./formatters.js");
  if (fmt.ROLE_LABELS && typeof fmt.ROLE_LABELS === "object") {
    externalRoleLabels = fmt.ROLE_LABELS;
  }
  if (fmt.DEPT_LABELS && typeof fmt.DEPT_LABELS === "object") {
    externalDeptLabels = fmt.DEPT_LABELS;
  }
} catch (_) {}

const ROLE_LABELS = {
  owner: "صاحب الشركة",
  admin: "مدير النظام",
  super_admin: "مدير عام",
  accounting: "محاسبة / إدارة",
  technician: "فني / تشغيل",
  warehouse: "أمين مخزن",
  ...externalRoleLabels,
};

const DEPT_LABELS = {
  accounting: "الحسابات",
  operations: "التشغيل",
  general: "عام",
  ...externalDeptLabels,
};

const NAV_ITEMS = [
  { href: "dashboard.html", label: "الرئيسية (المالية)", roles: ["owner"] },
  { href: "clients.html", label: "العملاء", roles: ["owner", "accounting"] },
  { href: "tasks.html", label: "المهام", roles: ["owner", "accounting", "technician", "warehouse"] },
  { href: "projects.html", label: "المشاريع", roles: ["owner", "accounting"] },
  { href: "work-orders.html", label: "أوامر الشغل", roles: ["owner", "accounting", "technician"] },
  { href: "pricing.html", label: "كتالوج التسعير", roles: ["owner", "accounting"] },
  { href: "inventory.html", label: "المخزن", roles: ["owner", "accounting", "warehouse", "technician"] },
  { href: "treasury.html", label: "الخزنة", roles: ["owner", "accounting"] },
  { href: "users-audit.html", label: "المستخدمين", roles: ["owner", "accounting"] },
];

const PAGE_KEY_BY_HREF = {
  "dashboard.html": "dashboard",
  "clients.html": "clients",
  "tasks.html": "tasks",
  "projects.html": "projects",
  "work-orders.html": "work_orders",
  "pricing.html": "pricing",
  "inventory.html": "inventory",
  "treasury.html": "treasury",
  "users-audit.html": "users_audit",
};

const PERMISSION_KEY_ALIASES = {
  dashboard: ["dashboard", "dashboard.html", "home", "overview"],
  clients: ["clients", "clients.html"],
  tasks: ["tasks", "tasks.html"],
  projects: ["projects", "projects.html"],
  work_orders: ["work_orders", "work-orders", "work-orders.html"],
  pricing: ["pricing", "pricing.html"],
  inventory: ["inventory", "inventory.html", "warehouse"],
  treasury: ["treasury", "treasury.html"],
  users_audit: ["users_audit", "users", "users.html", "users-audit.html", "audit"],
};

const BASE_PATH = new URL("./", window.location.href);

function resolvePage(fileName) {
  return new URL(fileName, BASE_PATH).href;
}

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizeRole(role) {
  return String(role || "").trim().toLowerCase();
}

function parseListField(val) {
  if (Array.isArray(val)) return val.map((x) => String(x || "").trim().toLowerCase()).filter(Boolean);
  if (typeof val === "string") {
    return val
      .split(",")
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean);
  }
  return [];
}

function extractEnabledPermissionKeys(permissions) {
  if (!permissions) return [];

  if (Array.isArray(permissions)) {
    return permissions.map((x) => String(x || "").trim().toLowerCase()).filter(Boolean);
  }

  if (typeof permissions === "string") {
    const trimmed = permissions.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        return extractEnabledPermissionKeys(JSON.parse(trimmed));
      } catch (_) {}
    }
    return trimmed
      .split(",")
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean);
  }

  if (typeof permissions === "object") {
    const keys = [];
    for (const [rawKey, val] of Object.entries(permissions)) {
      const key = String(rawKey || "").trim().toLowerCase();
      if (!key) continue;

      if (val === true) {
        keys.push(key);
      } else if (val && typeof val === "object") {
        const hasAnyFlag = Boolean(
          val.view ||
            val.read ||
            val.edit ||
            val.write ||
            val.create ||
            val.delete ||
            val.manage ||
            val.access
        );
        if (hasAnyFlag) keys.push(key);
      }
    }
    return keys;
  }

  return [];
}

function isFullAccessProfile(profile) {
  const role = normalizeRole(profile?.role);
  if (["owner", "admin", "super_admin"].includes(role)) return true;
  if (profile?.full_access === true || profile?.all_permissions === true) return true;
  const perms = extractEnabledPermissionKeys(profile?.permissions);
  return perms.includes("*") || perms.includes("all");
}

function hasRoleAccess(profile, allowedRoles = [], pageHref = "") {
  if (!profile) return false;
  if (isFullAccessProfile(profile)) return true;

  const normalizedAllowed = allowedRoles.map(normalizeRole).filter(Boolean);
  if (normalizedAllowed.length === 0) return true;

  const role = normalizeRole(profile.role);
  if (normalizedAllowed.includes(role)) return true;

  const extraRoles = parseListField(profile.extra_roles);
  if (extraRoles.some((r) => normalizedAllowed.includes(r))) return true;

  const perms = extractEnabledPermissionKeys(profile.permissions);
  if (pageHref) {
    const cleanHref = pageHref.split("/").pop();
    const pageKey = PAGE_KEY_BY_HREF[cleanHref];
    const aliases = pageKey ? (PERMISSION_KEY_ALIASES[pageKey] || [pageKey]) : [cleanHref];
    if (aliases.some((alias) => perms.includes(alias) || perms.includes(cleanHref))) {
      return true;
    }
  }

  return false;
}

function getLocalProfile() {
  try {
    const raw = localStorage.getItem("lamsa_local_profile");
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.id ? parsed : null;
  } catch (_) {
    return null;
  }
}

export async function initSession({ allowedRoles = [], pageTitle = "" }) {
  let profile = null;
  let session = null;

  try {
    const { data: sessData } = await supabase.auth.getSession();
    session = sessData?.session || null;

    if (session?.user?.id) {
      const { data: prof } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", session.user.id)
        .maybeSingle();
      if (prof) profile = prof;
    }
  } catch (_) {}

  if (!profile) {
    const localProf = getLocalProfile();
    if (localProf) {
      try {
        const { data: freshProf, error: freshErr } = await supabase
          .from("profiles")
          .select("*")
          .eq("id", localProf.id)
          .maybeSingle();

        if (!freshErr && freshProf) {
          profile = freshProf;
          localStorage.setItem("lamsa_local_profile", JSON.stringify(freshProf));
        } else {
          profile = localProf;
        }
      } catch (_) {
        profile = localProf;
      }
    }
  }

  if (!profile || profile.is_active === false) {
    localStorage.removeItem("lamsa_local_profile");
    try {
      if (session) await supabase.auth.signOut();
    } catch (_) {}
    window.location.replace(resolvePage("index.html"));
    return null;
  }

  const currentPage = window.location.pathname.split("/").pop() || "index.html";

  if (!hasRoleAccess(profile, allowedRoles, currentPage)) {
    const fallback = isFullAccessProfile(profile)
      ? "dashboard.html"
      : normalizeRole(profile.role) === "warehouse"
      ? "inventory.html"
      : "work-orders.html";

    if (currentPage !== fallback) {
      window.location.replace(resolvePage(fallback));
      return null;
    }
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
      .filter((item) => hasRoleAccess(profile, item.roles, item.href))
      .map((item) => {
        const active = item.href === currentPage ? "active" : "";
        return `<li><a class="nav-link ${active}" href="${escapeHtml(item.href)}">${escapeHtml(item.label)}</a></li>`;
      })
      .join("");

    const roleKey = normalizeRole(profile.role);
    const roleLabel = isFullAccessProfile(profile) && roleKey === "technician"
      ? `${ROLE_LABELS[roleKey]} (صلاحيات كاملة)`
      : (ROLE_LABELS[roleKey] || profile.role);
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
        <div style="font-weight:700;font-size:0.9rem;">${escapeHtml(profile.full_name || "")}</div>
        <div style="font-size:0.78rem;color:var(--muted);margin-bottom:10px;">
          ${escapeHtml(roleLabel)}${escapeHtml(deptText)}
        </div>
        <button id="logoutBtn" class="btn btn-danger btn-sm" style="width:100%;">تسجيل الخروج</button>
      </div>
    `;

    document.getElementById("logoutBtn")?.addEventListener("click", async () => {
      localStorage.removeItem("lamsa_local_profile");
      try {
        await supabase.auth.signOut();
      } catch (_) {}
      window.location.replace(resolvePage("index.html"));
    });

    document.getElementById("closeSidebarBtn")?.addEventListener("click", () => {
      sidebarEl.classList.remove("open");
    });
  }

  if (topbarEl) {
    topbarEl.innerHTML = `
      <div class="topbar-right">
        <button id="openSidebarBtn" class="mobile-menu-btn">☰</button>
        <h1 style="margin:0;font-size:1.15rem;font-weight:800;">${escapeHtml(pageTitle)}</h1>
      </div>
      <div style="display:flex;align-items:center;gap:10px;">
        <span class="badge badge-info ltr-code">${escapeHtml(profile.phone || "")}</span>
      </div>
    `;

    document.getElementById("openSidebarBtn")?.addEventListener("click", () => {
      document.getElementById("sidebar")?.classList.toggle("open");
    });
  }
}

export async function logAudit(profile, action, entityType, entityId = "", details = {}) {
  if (!profile) return;
  try {
    await supabase.from("audit_logs").insert({
      actor_id: profile.id,
      actor_name: profile.full_name,
      action,
      entity_type: entityType,
      entity_id: String(entityId || ""),
      details,
    });
  } catch (_) {}
}
