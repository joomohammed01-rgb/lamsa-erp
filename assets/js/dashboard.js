import { supabase } from "./config.js";
import { initSession } from "./auth-guard.js";
import { formatMoney, todayISO } from "./formatters.js";

const ENABLE_OPTIONAL_TABLES = false;

const OPTIONAL_TABLES = new Set([
  "project_payments",
  "suppliers",
  "supplier_invoices",
  "supplier_payments",
  "payroll_weeks",
  "payroll_entries",
]);

function isMissingTableError(err) {
  const msg = String(err?.message || "").toLowerCase();
  const code = String(err?.code || "");
  return (
    code === "PGRST205" ||
    code === "42P01" ||
    msg.includes("schema cache") ||
    msg.includes("does not exist")
  );
}

async function safeSelect(queryPromise, tableName = "") {
  try {
    const res = await queryPromise;
    const error = res?.error || null;
    if (error && OPTIONAL_TABLES.has(tableName) && isMissingTableError(error)) {
      return { data: [], error: null };
    }
    return {
      data: Array.isArray(res?.data) ? res.data : [],
      error,
    };
  } catch (err) {
    return { data: [], error: { message: err?.message || String(err) } };
  }
}

function optionalQuery(tableName, queryFactory) {
  if (!ENABLE_OPTIONAL_TABLES) {
    return Promise.resolve({ data: [], error: null });
  }
  return safeSelect(queryFactory(), tableName);
}

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function toNum(val) {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

async function loadDashboard() {
  const msgBox = document.getElementById("dashMsg");
  const dueWrap = document.getElementById("statDueCollectionsWrap");

  try {
    const results = await Promise.all([
      safeSelect(supabase.from("clients").select("id"), "clients"),
      safeSelect(supabase.from("projects").select("id, status"), "projects"),
      safeSelect(supabase.from("work_orders").select("id, project_id, total_price, status"), "work_orders"),
      safeSelect(
        supabase.from("treasury_transactions").select("direction, amount, description, created_at"),
        "treasury_transactions"
      ),
      optionalQuery("project_payments", () =>
        supabase.from("project_payments").select("project_id, amount, payment_type, due_date, paid_at")
      ),
      optionalQuery("suppliers", () =>
        supabase.from("suppliers").select("id, name")
      ),
      optionalQuery("supplier_invoices", () =>
        supabase.from("supplier_invoices").select("supplier_id, doc_type, total_amount, paid_now, due_date, invoice_number")
      ),
      optionalQuery("supplier_payments", () =>
        supabase.from("supplier_payments").select("supplier_id, amount, payment_kind")
      ),
      optionalQuery("payroll_weeks", () =>
        supabase.from("payroll_weeks").select("id, week_label, is_closed")
      ),
      optionalQuery("payroll_entries", () =>
        supabase.from("payroll_entries").select("payroll_week_id, net_payout")
      ),
    ]);

    const errors = results.map((r) => r.error).filter(Boolean);
    if (errors.length > 0 && msgBox) {
      msgBox.textContent =
        "تنبيه: تعذر تحميل بعض بيانات اللوحة: " +
        errors.map((e) => e.message).join(" | ");
      msgBox.className = "alert-box alert-error";
      msgBox.style.display = "block";
    } else if (msgBox) {
      msgBox.style.display = "none";
    }

    const clients = results[0].data;
    const projects = results[1].data;
    const workOrders = results[2].data;
    const treasury = results[3].data;
    const payments = results[4].data;
    const suppliers = results[5].data;
    const supInvoices = results[6].data;
    const supPayments = results[7].data;
    const payrollWeeks = results[8].data;
    const payrollEntries = results[9].data;

    // 1. الأعداد
    setText("statClientsCount", String(clients.length));
    setText("statProjectsCount", String(projects.length));
    setText("statWorkOrdersCount", String(workOrders.length));

    // 2. الخزنة
    const isIn = (d) =>
      ["in", "income", "deposit", "credit"].includes(String(d || "").toLowerCase());
    const isOut = (d) =>
      ["out", "expense", "withdraw", "debit"].includes(String(d || "").toLowerCase());

    const cashIn = treasury
      .filter((t) => isIn(t.direction))
      .reduce((s, t) => s + Math.abs(toNum(t.amount)), 0);
    const cashOut = treasury
      .filter((t) => isOut(t.direction))
      .reduce((s, t) => s + Math.abs(toNum(t.amount)), 0);
    const cashBalance = cashIn - cashOut;

    setText("statTreasuryBalance", formatMoney(cashBalance));

    // 3. أجل الشركة لينا (مستحقات عند العملاء)
    const totalWOValue = workOrders.reduce((s, w) => s + toNum(w.total_price), 0);
    const collectedFromClients = payments
      .filter((p) => p.payment_type === "paid" || Boolean(p.paid_at))
      .reduce((s, p) => s + toNum(p.amount), 0);
    const receivables = Math.max(0, totalWOValue - collectedFromClients);

    setText("statReceivables", formatMoney(receivables));

    // 4. اللي على الشركة (موردين + مرتبات الأسبوع المفتوح)
    let payablesToSuppliers = 0;
    let creditAtSuppliers = 0;

    suppliers.forEach((sup) => {
      const invs = supInvoices.filter((i) => i.supplier_id === sup.id);
      const pays = supPayments.filter((p) => p.supplier_id === sup.id);

      const invoicesTotal = invs
        .filter((i) => i.doc_type !== "return")
        .reduce((s, i) => s + toNum(i.total_amount), 0);
      const returnsTotal = invs
        .filter((i) => i.doc_type === "return")
        .reduce((s, i) => s + toNum(i.total_amount), 0);
      const paidAtInvoice = invs
        .filter((i) => i.doc_type !== "return")
        .reduce((s, i) => s + toNum(i.paid_now), 0);
      const extraPaid = pays.reduce((s, p) => s + toNum(p.amount), 0);

      const net = invoicesTotal - returnsTotal - (paidAtInvoice + extraPaid);
      if (net > 0) payablesToSuppliers += net;
      else if (net < 0) creditAtSuppliers += Math.abs(net);
    });

    const openWeekIds = new Set(
      payrollWeeks.filter((w) => !w.is_closed).map((w) => w.id)
    );
    const openPayrollDue = payrollEntries
      .filter((e) => openWeekIds.has(e.payroll_week_id) && toNum(e.net_payout) > 0)
      .reduce((s, e) => s + toNum(e.net_payout), 0);

    const totalLiabilities = payablesToSuppliers + openPayrollDue;
    setText("statPayables", formatMoney(totalLiabilities));

    // 5. الصافي اللحظي
    const instantNet = cashBalance + receivables + creditAtSuppliers - totalLiabilities;
    const netEl = document.getElementById("statInstantNet");
    if (netEl) {
      netEl.textContent = formatMoney(instantNet);
      netEl.style.color = instantNet >= 0 ? "var(--success)" : "var(--danger, #dc2626)";
    }

    // 6. مواعيد التحصيل المستحقة
    const today = todayISO();
    const duePayments = payments.filter(
      (p) =>
        p.payment_type === "scheduled" &&
        !p.paid_at &&
        p.due_date &&
        p.due_date <= today
    );

    if (dueWrap) {
      if (!duePayments.length) {
        dueWrap.innerHTML = `<div style="color:var(--muted);font-size:0.88rem;">لا توجد مواعيد تحصيل مستحقة اليوم.</div>`;
      } else {
        dueWrap.innerHTML = duePayments
          .slice(0, 5)
          .map(
            (p) =>
              `<div style="padding:5px 0;border-bottom:1px solid var(--border);font-size:0.86rem;">استحقاق: <span class="ltr-code">${escapeHtml(p.due_date)}</span> — ${formatMoney(toNum(p.amount))}</div>`
          )
          .join("");
      }
    }
  } catch (err) {
    if (msgBox) {
      msgBox.textContent = "تعذر تحميل لوحة التحكم: " + (err?.message || err);
      msgBox.className = "alert-box alert-error";
      msgBox.style.display = "block";
    }
  }
}

const ctx = await initSession({
  allowedRoles: ["owner"],
  pageTitle: "الرئيسية — صاحب الشركة",
});

if (ctx) {
  await loadDashboard();
}
