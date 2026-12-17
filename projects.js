import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";
import { formatMoney } from "./formatters.js";

const ctx = await initSession({ allowedRoles: ["owner", "accounting", "technician"], pageTitle: "المشاريع" });
let projects = [], workOrders = [], treasuryTx = [];

const canSeePrices = ctx && (ctx.profile.role === "owner" || ctx.profile.role === "accounting");
const canManage = ctx && (ctx.profile.role === "owner" || ctx.profile.role === "accounting");

if (ctx) {
  if (!canManage) {
    const addBtn = document.getElementById("addProjectBtn");
    if (addBtn) addBtn.style.display = "none";
  }
  document.getElementById("projSearch")?.addEventListener("input", renderTable);
  await loadProjects();
}

function showMsg(text, isErr = false) {
  const el = document.getElementById("projMsg");
  if (!el) return;
  el.textContent = text;
  el.className = `alert-box ${isErr ? "alert-error" : "alert-ok"}`;
  el.style.display = "block";
}

function escapeAttr(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

async function loadProjects() {
  const [{ data: pr }, { data: wos }, { data: tx }] = await Promise.all([
    supabase.from("projects").select("*").order("created_at", { ascending: false }),
    supabase.from("work_orders").select("id, project_id, total_price"),
    supabase.from("treasury_transactions").select("project_id, direction, amount, category"),
  ]);

  projects = pr || [];
  workOrders = wos || [];
  treasuryTx = tx || [];
  renderTable();
}

window.__deleteProject = async (projId, projTitle) => {
  if (!canManage) return showMsg("ليس لديك صلاحية حذف المشروع.", true);
  if (!confirm(`هل أنت متأكد من حذف المشروع (${projTitle})؟`)) return;

  const { error } = await supabase.from("projects").delete().eq("id", projId);
  if (error) return showMsg(error.message, true);

  await logAudit(ctx.profile, "حذف مشروع", "projects", projId, { title: projTitle });
  showMsg("تم حذف المشروع بنجاح.");
  await loadProjects();
};

function renderTable() {
  const q = (document.getElementById("projSearch")?.value || "").trim().toLowerCase();

  const woCountByProj = {};
  const woTotalByProj = {};
  (workOrders || []).forEach((w) => {
    if (!w.project_id) return;
    woCountByProj[w.project_id] = (woCountByProj[w.project_id] || 0) + 1;
    woTotalByProj[w.project_id] = (woTotalByProj[w.project_id] || 0) + Number(w.total_price || 0);
  });

  const collectedByProj = {};
  (treasuryTx || []).forEach((t) => {
    if (!t.project_id) return;
    const amt = Number(t.amount || 0);
    if (t.direction === "in" || t.category === "client_collection") {
      collectedByProj[t.project_id] = (collectedByProj[t.project_id] || 0) + amt;
    }
  });

  const filtered = projects.filter((p) => {
    const code = String(p.code || "").toLowerCase();
    const title = String(p.title || "").toLowerCase();
    const client = String(p.client_name || "").toLowerCase();
    return !q || code.includes(q) || title.includes(q) || client.includes(q);
  });

  const wrap = document.getElementById("projectsTableWrap");
  if (!wrap) return;

  const colCount = canSeePrices ? 8 : 6;
  const rowsHtml = filtered.length
    ? filtered.map((p) => {
        const woCount = woCountByProj[p.id] || 0;
        const totalOrders = woTotalByProj[p.id] || 0;
        const collected = collectedByProj[p.id] || 0;
        const remaining = Math.max(0, totalOrders - collected);
        const safeTitle = escapeAttr(p.title || "مشروع");
        const safeId = escapeAttr(p.id);

        const actionsHtml = canManage
          ? `
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <a href="./project-form.html?id=${encodeURIComponent(p.id)}" class="btn btn-ghost btn-sm">تعديل</a>
              <button type="button" class="btn btn-danger btn-sm" onclick="window.__deleteProject('${safeId}', '${safeTitle}')">حذف</button>
            </div>
          `
          : `<span style="color:var(--muted);">—</span>`;

        return `
          <tr>
            <td class="ltr-code"><strong>${p.code || "-"}</strong></td>
            <td><strong>${p.title || "-"}</strong></td>
            <td>${p.client_name || "-"}</td>
            <td>${woCount}</td>
            ${canSeePrices ? `<td>${formatMoney(totalOrders)}</td>` : ""}
            ${canSeePrices ? `<td style="color:var(--success);font-weight:700;">${formatMoney(collected)}</td>` : ""}
            ${canSeePrices ? `<td style="color:var(--warning);font-weight:700;">${formatMoney(remaining)}</td>` : ""}
            <td>${actionsHtml}</td>
          </tr>
        `;
      }).join("")
    : `
      <tr>
        <td colspan="${colCount}" style="text-align:center;color:var(--muted);padding:18px;">لا توجد مشاريع مسجلة.</td>
      </tr>
    `;

  wrap.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>الكود</th>
            <th>المشروع</th>
            <th>العميل</th>
            <th>أوامر الشغل</th>
            ${canSeePrices ? `<th>إجمالي الأوامر</th>` : ""}
            ${canSeePrices ? `<th>المحصل</th>` : ""}
            ${canSeePrices ? `<th>المتبقي</th>` : ""}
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
