import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";

const ctx = await initSession({
  allowedRoles: ["owner", "accounting", "technician"],
  pageTitle: "أوامر الشغل",
});

let projects = [];
let workOrders = [];

const canManageWo = Boolean(
  ctx && (ctx.profile?.role === "owner" || ctx.profile?.role === "accounting")
);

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

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function bindEvents() {
  document.getElementById("createWoBtn")?.addEventListener("click", () => {
    window.location.href = "./work-order-form.html";
  });
  document.getElementById("woSearch")?.addEventListener("input", renderTable);
}

async function loadWorkOrders() {
  const [{ data: pr, error: prErr }, { data: wos, error: woErr }] = await Promise.all([
    supabase.from("projects").select("*").order("created_at", { ascending: false }),
    supabase.from("work_orders").select("*").order("created_at", { ascending: false }),
  ]);

  if (prErr || woErr) {
    showMsg((prErr || woErr)?.message || "تعذر تحميل أوامر الشغل.", true);
  }

  projects = pr || [];
  workOrders = wos || [];
  renderTable();
}

window.__deleteWO = async (woId, woCode) => {
  if (!canManageWo) return showMsg("ليس لديك صلاحية حذف أمر الشغل.", true);
  if (!confirm(`هل أنت متأكد من حذف أمر الشغل (${woCode})؟`)) return;

  const { error } = await supabase.from("work_orders").delete().eq("id", woId);
  if (error) return showMsg(error.message, true);

  await logAudit(ctx.profile, "حذف أمر شغل", "work_orders", woId, { code: woCode });
  showMsg("تم حذف أمر الشغل بنجاح.");
  await loadWorkOrders();
};

function renderTable() {
  const q = (document.getElementById("woSearch")?.value || "").trim().toLowerCase();
  const projMap = Object.fromEntries(projects.map((p) => [p.id, p]));

  const filtered = workOrders.filter((w) => {
    const p = projMap[w.project_id];
    const codeVal = w.code || w.wo_number || w.order_number || "";
    const maquetteVal = w.wo_number || w.order_number || w.maquette_code || "";
    const projName = p?.title || p?.name || p?.code || "";

    const hay = [
      codeVal,
      maquetteVal,
      w.item_name,
      projName,
      p?.code,
      p?.client_name,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    return !q || hay.includes(q);
  });

  const wrap = document.getElementById("workOrdersTableWrap");
  if (!wrap) return;

  const rowsHtml = filtered.length
    ? filtered
        .map((w) => {
          const p = projMap[w.project_id];
          const rawCode = w.code || w.wo_number || w.order_number || "-";
          const rawMaquette = w.wo_number || w.order_number || w.maquette_code || "-";
          const projName = p?.title || p?.name || p?.code || "-";

          const safeCode = escapeHtml(rawCode);
          const safeItem = escapeHtml(w.item_name || "-");
          const safeMaquette = escapeHtml(rawMaquette);
          const safeProj = escapeHtml(projName);
          const safeClient = escapeHtml(p?.client_name || "-");
          const jsCode = JSON.stringify(String(rawCode));

          return `
            <tr>
              <td class="ltr-code"><strong>${safeCode}</strong></td>
              <td>${safeItem}</td>
              <td class="ltr-code">${safeMaquette}</td>
              <td>${safeProj}</td>
              <td>${safeClient}</td>
              <td>
                <a class="btn btn-info btn-sm" href="./work-order-tasks.html?id=${encodeURIComponent(w.id)}">المهام</a>
              </td>
              <td>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  ${
                    canManageWo
                      ? `<a class="btn btn-ghost btn-sm" href="./work-order-form.html?id=${encodeURIComponent(w.id)}">تعديل</a>`
                      : ""
                  }
                  ${
                    canManageWo
                      ? `<button type="button" class="btn btn-danger btn-sm" onclick='window.__deleteWO(${JSON.stringify(w.id)}, ${jsCode})'>حذف</button>`
                      : ""
                  }
                  <a class="btn btn-primary btn-sm" href="./work-order-print.html?id=${encodeURIComponent(w.id)}">طباعة A4</a>
                </div>
              </td>
            </tr>
          `;
        })
        .join("")
    : `
      <tr>
        <td colspan="7" style="text-align:center;color:var(--muted);padding:18px;">لا توجد أوامر شغل مطابقة.</td>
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
