import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";

const ctx = await initSession({ allowedRoles: ["owner", "accounting", "technician"], pageTitle: "أوامر الشغل" });
let projects = [], workOrders = [];

const canManageWo = ctx && (ctx.profile.role === "owner" || ctx.profile.role === "accounting");

if (ctx) {
  bindEvents();
  await loadWorkOrders();
}

function showMsg(text, isErr = false) {
  const el = document.getElementById("woMsg");
  if (!el) return;
  el.textContent = text;
  el.className = `alert-box ${isErr ? "alert-error" : "alert-ok"}`;
  el.style.display = "block";
}

function bindEvents() {
  document.getElementById("createWoBtn")?.addEventListener("click", () => {
    window.location.href = "./work-order-form.html";
  });
  document.getElementById("woSearch")?.addEventListener("input", renderTable);
  document.getElementById("woFilterStatus")?.addEventListener("change", renderTable);
}

async function loadWorkOrders() {
  const [{ data: pr, error: prErr }, { data: wos, error: woErr }] = await Promise.all([
    supabase.from("projects").select("id, code, title, client_name").order("created_at", { ascending: false }),
    supabase.from("work_orders").select("*").order("created_at", { ascending: false }),
  ]);

  if (prErr) showMsg(prErr.message, true);
  if (woErr) showMsg(woErr.message, true);

  projects = pr || [];
  workOrders = wos || [];
  renderTable();
}

window.__deleteWO = async (woId, woCode) => {
  if (!canManageWo) return showMsg("ليس لديك صلاحية حذف أمر الشغل.", true);
  if (!confirm(`هل أنت متأكد من حذف أمر الشغل (${woCode})؟`)) return;

  const { error } = await supabase.from("work_orders").delete().eq("id", woId);
  if (error) return showMsg(error.message, true);

  await logAudit(ctx.profile, "حذف أمر شغل", "work_orders", woId, { wo_number: woCode });
  showMsg("تم حذف أمر الشغل بنجاح.");
  await loadWorkOrders();
};

function renderTable() {
  const q = (document.getElementById("woSearch")?.value || "").trim().toLowerCase();
  const statusFilter = document.getElementById("woFilterStatus")?.value || "";
  const projMap = Object.fromEntries(projects.map((p) => [p.id, p]));

  const filtered = workOrders.filter((w) => {
    const p = projMap[w.project_id];
    const codeStr = String(w.wo_number || "").toLowerCase();
    const itemStr = String(w.item_name || "").toLowerCase();
    const maquetteStr = String(w.maquette_code || "").toLowerCase();
    const projTitle = String(p?.title || "").toLowerCase();
    const projCode = String(p?.code || "").toLowerCase();
    const clientName = String(p?.client_name || "").toLowerCase();

    const matchQ =
      !q ||
      codeStr.includes(q) ||
      itemStr.includes(q) ||
      maquetteStr.includes(q) ||
      projTitle.includes(q) ||
      projCode.includes(q) ||
      clientName.includes(q);

    const matchStatus = !statusFilter || w.status === statusFilter;
    return matchQ && matchStatus;
  });

  const wrap = document.getElementById("workOrdersTableWrap");
  if (!wrap) return;

  const rowsHtml = filtered.length
    ? filtered.map((w) => {
        const p = projMap[w.project_id];
        return `
          <tr>
            <td class="ltr-code"><strong>${w.wo_number || "-"}</strong></td>
            <td>${w.item_name || "-"}</td>
            <td class="ltr-code">${w.maquette_code || "-"}</td>
            <td>${p ? p.title : "-"}</td>
            <td>${p ? (p.client_name || "-") : "-"}</td>
            <td>
              <a class="btn btn-info btn-sm" href="./work-order-tasks.html?id=${w.id}">المهام</a>
            </td>
            <td>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                ${canManageWo ? `<a class="btn btn-ghost btn-sm" href="./work-order-form.html?id=${w.id}">تعديل</a>` : ""}
                ${canManageWo ? `<button type="button" class="btn btn-danger btn-sm" onclick="window.__deleteWO('${w.id}', '${w.wo_number || ""}')">حذف</button>` : ""}
                <a class="btn btn-primary btn-sm" href="./work-order-print.html?id=${w.id}">طباعة A4</a>
              </div>
            </td>
          </tr>
        `;
      }).join("")
    : `
      <tr>
        <td colspan="7" style="text-align:center;color:var(--muted);padding:18px;">لا توجد أوامر شغل مسجلة.</td>
      </tr>
    `;

  wrap.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>الكود</th>
            <th>أمر الشغل</th>
            <th>الماكت</th>
            <th>المشروع</th>
            <th>العميل</th>
            <th>المهام</th>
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
