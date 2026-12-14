import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";
import { formatMoney, WO_STATUS_LABELS } from "./formatters.js";

const ctx = await initSession({ allowedRoles: ["owner", "accounting", "technician"], pageTitle: "أوامر الشغل" });
let projects = [], workOrders = [];

const canSeePrices = ctx && (ctx.profile.role === "owner" || ctx.profile.role === "accounting");
const canDeleteWo = ctx && (ctx.profile.role === "owner" || ctx.profile.role === "accounting");

if (ctx) {
  bindEvents();
  await loadAll();
}

function showMsg(text, isErr = false) {
  const el = document.getElementById("woMsg");
  if (!el) return;
  el.textContent = text;
  el.className = `alert-box ${isErr ? "alert-error" : "alert-ok"}`;
  el.style.display = "block";
}

function bindEvents() {
  document.getElementById("newWoBtn")?.addEventListener("click", () => {
    window.location.href = "./work-order-form.html";
  });
  document.getElementById("woSearch")?.addEventListener("input", renderWorkOrders);
  document.getElementById("woFilterStatus")?.addEventListener("change", renderWorkOrders);
}

async function loadAll() {
  const [{ data: pr }, { data: wos }] = await Promise.all([
    supabase.from("projects").select("id, code, title, client_name").order("created_at", { ascending: false }),
    supabase.from("work_orders").select("*").order("created_at", { ascending: false }),
  ]);

  projects = pr || [];
  workOrders = wos || [];
  renderWorkOrders();
}

window.__deleteWO = async (woId, woNumber) => {
  if (!canDeleteWo) return showMsg("ليس لديك صلاحية حذف أمر الشغل.", true);
  if (!confirm(`هل أنت متأكد من حذف أمر الشغل (${woNumber})؟`)) return;

  const { error } = await supabase.from("work_orders").delete().eq("id", woId);
  if (error) return showMsg(error.message, true);

  await logAudit(ctx.profile, "حذف أمر شغل", "work_orders", woId, { wo_number: woNumber });
  showMsg("تم حذف أمر الشغل بنجاح.");
  await loadAll();
};

function renderWorkOrders() {
  const q = (document.getElementById("woSearch")?.value || "").trim().toLowerCase();
  const statusFilter = document.getElementById("woFilterStatus")?.value || "";
  const projMap = Object.fromEntries(projects.map((p) => [p.id, p]));

  const filtered = workOrders.filter((w) => {
    const p = projMap[w.project_id];
    const matchQ = !q ||
      String(w.wo_number || "").toLowerCase().includes(q) ||
      String(w.item_name || "").toLowerCase().includes(q) ||
      (p && (
        String(p.code || "").toLowerCase().includes(q) ||
        String(p.title || "").toLowerCase().includes(q) ||
        String(p.client_name || "").toLowerCase().includes(q)
      ));
    const matchSt = !statusFilter || w.status === statusFilter;
    return matchQ && matchSt;
  });

  const listEl = document.getElementById("workOrdersList");
  if (!listEl) return;

  if (!filtered.length) {
    listEl.innerHTML = `<p style="color:var(--muted);">لا توجد أوامر شغل.</p>`;
    return;
  }

  listEl.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>كود أمر الشغل</th>
            <th>اسم المشروع</th>
            <th>اسم العميل</th>
            <th>الحالة</th>
            <th>عدد وأهمية أمر الشغل</th>
            <th>المهام</th>
            <th>الإجراءات</th>
          </tr>
        </thead>
        <tbody>
          ${filtered.map((w) => {
            const p = projMap[w.project_id];
            const importanceText = canSeePrices
              ? `${w.quantity} | ${formatMoney(w.total_price)}`
              : `${w.quantity} ${w.pricing_type === "meter" ? "م" : "قطعة"}`;
            return `
              <tr>
                <td class="ltr-code"><strong>${w.wo_number}</strong></td>
                <td>${p ? p.title : w.item_name}</td>
                <td>${p ? (p.client_name || "-") : "-"}</td>
                <td><span class="badge badge-warning">${WO_STATUS_LABELS[w.status] || w.status}</span></td>
                <td style="font-weight:700;color:var(--success);">${importanceText}</td>
                <td>
                  <a class="btn btn-info btn-sm" href="./work-order-tasks.html?id=${w.id}">المهام</a>
                </td>
                <td>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    <a class="btn btn-secondary btn-sm" href="./work-order-details.html?id=${w.id}">التفاصيل</a>
                    <a class="btn btn-primary btn-sm" href="./work-order-print.html?id=${w.id}">طباعة</a>
                    <a class="btn btn-ghost btn-sm" href="./work-order-form.html?id=${w.id}">تعديل</a>
                    ${canDeleteWo ? `<button type="button" class="btn btn-danger btn-sm" onclick="window.__deleteWO('${w.id}', '${w.wo_number}')">حذف</button>` : ""}
                  </div>
                </td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>
    </div>
  `;
}
