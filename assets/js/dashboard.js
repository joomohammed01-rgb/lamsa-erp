import { supabase } from "./config.js";
import { initSession } from "./auth-guard.js";
import { formatMoney } from "./formatters.js";

const ctx = await initSession({ allowedRoles: ["owner", "accounting", "technician"], pageTitle: "الرئيسية" });
const canSeeFinancials = ctx && (ctx.profile.role === "owner" || ctx.profile.role === "accounting");

if (ctx) {
  await loadDashboard();
}

function showMsg(text, isErr = false) {
  const el = document.getElementById("dashMsg");
  if (!el) return;
  el.textContent = text;
  el.className = `alert-box ${isErr ? "alert-error" : "alert-ok"}`;
  el.style.display = "block";
}

async function loadDashboard() {
  try {
    const [{ data: cl }, { data: pr }, { data: wos }, { data: tx }] = await Promise.all([
      supabase.from("clients").select("id"),
      supabase.from("projects").select("id, title, client_name"),
      supabase.from("work_orders").select("id, project_id, wo_number, item_name, total_price, delivery_date, status"),
      supabase.from("treasury_transactions").select("project_id, direction, amount, category"),
    ]);

    const clientsCount = (cl || []).length;
    const projectsList = pr || [];
    const wosList = wos || [];
    const txList = tx || [];

    document.getElementById("statClientsCount").textContent = String(clientsCount);
    document.getElementById("statProjectsCount").textContent = String(projectsList.length);
    document.getElementById("statWorkOrdersCount").textContent = String(wosList.length);

    const totalOrdersAmount = wosList.reduce((sum, w) => sum + Number(w.total_price || 0), 0);

    let cashIn = 0;
    let cashOut = 0;
    let payablesOut = 0;
    const collectedByProject = {};

    for (const t of txList) {
      const amt = Number(t.amount || 0);
      if (t.direction === "in") {
        cashIn += amt;
        if (t.project_id) {
          collectedByProject[t.project_id] = (collectedByProject[t.project_id] || 0) + amt;
        }
      } else {
        cashOut += amt;
        if (t.category === "supplier_payment" || t.category === "employee_advance") {
          payablesOut += amt;
        }
      }
    }

    const totalCollected = Object.values(collectedByProject).reduce((a, b) => a + b, 0);
    const receivables = Math.max(0, totalOrdersAmount - totalCollected);
    const treasuryBalance = cashIn - cashOut;
    const instantNet = treasuryBalance + receivables - payablesOut;

    if (canSeeFinancials) {
      document.getElementById("statTreasuryBalance").textContent = formatMoney(treasuryBalance);
      document.getElementById("statReceivables").textContent = formatMoney(receivables);
      document.getElementById("statPayables").textContent = formatMoney(payablesOut);
      document.getElementById("statInstantNet").textContent = formatMoney(instantNet);
    } else {
      ["statTreasuryBalance", "statReceivables", "statPayables", "statInstantNet"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.textContent = "مقيد بالصلاحيات";
      });
    }

    const projMap = Object.fromEntries(projectsList.map((p) => [p.id, p]));
    const dueOrders = wosList
      .filter((w) => w.delivery_date && w.status !== "delivered")
      .sort((a, b) => String(a.delivery_date).localeCompare(String(b.delivery_date)))
      .slice(0, 5);

    const dueWrap = document.getElementById("statDueCollectionsWrap");
    if (dueWrap) {
      if (!dueOrders.length) {
        dueWrap.innerHTML = `<div style="color:var(--muted);font-size:0.9rem;">لا توجد مواعيد تحصيل مستحقة حاليًا.</div>`;
      } else {
        dueWrap.innerHTML = dueOrders.map((w) => {
          const p = projMap[w.project_id];
          return `
            <div style="padding:6px 0;border-bottom:1px solid var(--border);font-size:0.88rem;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <span><strong>${p?.client_name || p?.title || w.item_name}</strong> (${w.wo_number})</span>
              <span class="ltr-code" style="color:var(--warning);font-weight:700;">${w.delivery_date}</span>
            </div>
          `;
        }).join("");
      }
    }
  } catch (err) {
    showMsg(err.message || "حدث خطأ أثناء تحميل بيانات الرئيسية", true);
  }
}
