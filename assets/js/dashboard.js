import { supabase } from "./config.js";
import { initSession } from "./auth-guard.js";
import { formatMoney, todayISO } from "./formatters.js";

const ctx = await initSession({
  allowedRoles: ["owner"],
  pageTitle: "الرئيسية — صاحب الشركة",
});

if (ctx) {
  await loadDashboard();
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

async function safeSelect(queryPromise) {
  try {
    const res = await queryPromise;
    return { data: Array.isArray(res?.data) ? res.data : [], error: res?.error || null };
  } catch (err) {
    return { data: [], error: { message: err?.message || String(err) } };
  }
}

async function loadDashboard() {
  const root = document.getElementById("dashboardRoot");
  const msgBox = document.getElementById("dashMsg");
  if (!root) return;

  root.innerHTML = `<div class="panel" style="text-align:center;color:var(--muted);">جاري تحميل بيانات اللوحة...</div>`;

  try {
    const results = await Promise.all([
      safeSelect(supabase.from("projects").select("id, status")),
      safeSelect(supabase.from("work_orders").select("id, project_id, total_price, status")),
      safeSelect(supabase.from("treasury_transactions").select("direction, amount, description, created_at")),
      safeSelect(supabase.from("project_payments").select("project_id, amount, payment_type, due_date, paid_at")),
      safeSelect(supabase.from("suppliers").select("id, name")),
      safeSelect(supabase.from("supplier_invoices").select("supplier_id, doc_type, total_amount, paid_now, due_date, invoice_number")),
      safeSelect(supabase.from("supplier_payments").select("supplier_id, amount, payment_kind")),
      safeSelect(supabase.from("payroll_weeks").select("id, week_label, is_closed")),
      safeSelect(supabase.from("payroll_entries").select("payroll_week_id, net_payout")),
      safeSelect(supabase.from("inventory_items").select("*")),
      safeSelect(
        supabase
          .from("work_order_stages")
          .select("stage_name, status, completed_at")
          .eq("status", "completed")
          .order("completed_at", { ascending: false })
          .limit(6)
      ),
      safeSelect(supabase.from("clients").select("id")),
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

    const projects = results[0].data;
    const workOrders = results[1].data;
    const treasury = results[2].data;
    const payments = results[3].data;
    const suppliers = results[4].data;
    const supInvoices = results[5].data;
    const supPayments = results[6].data;
    const payrollWeeks = results[7].data;
    const payrollEntries = results[8].data;
    const invItems = results[9].data;
    const stages = results[10].data;
    const clients = results[11].data;

    // 1. المشاريع
    const activeProjects = projects.filter((p) => p.status === "active").length;
    const completedProjects = projects.length - activeProjects;

    // 2. أوامر الشغل
    const openWOs = workOrders.filter((w) => w.status !== "delivered").length;
    const deliveredWOs = workOrders.filter((w) => w.status === "delivered").length;

    // 3. الخزنة
    const isIn = (d) => ["in", "income", "deposit", "credit"].includes(String(d || "").toLowerCase());
    const isOut = (d) => ["out", "expense", "withdraw", "debit"].includes(String(d || "").toLowerCase());
    const cashIn = treasury
      .filter((t) => isIn(t.direction))
      .reduce((s, t) => s + Math.abs(toNum(t.amount)), 0);
    const cashOut = treasury
      .filter((t) => isOut(t.direction))
      .reduce((s, t) => s + Math.abs(toNum(t.amount)), 0);
    const cashBalance = cashIn - cashOut;

    // 4. آجل الشركة (لينا بره عند العملاء)
    const totalWOValue = workOrders.reduce((s, w) => s + toNum(w.total_price), 0);
    const collectedFromClients = payments
      .filter((p) => p.payment_type === "paid" || Boolean(p.paid_at))
      .reduce((s, p) => s + toNum(p.amount), 0);
    const receivables = Math.max(0, totalWOValue - collectedFromClients);

    // 5. الموردين ومرتبات الأسبوع المفتوح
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

    const openWeekIds = new Set(payrollWeeks.filter((w) => !w.is_closed).map((w) => w.id));
    const openPayrollDue = payrollEntries
      .filter((e) => openWeekIds.has(e.payroll_week_id) && toNum(e.net_payout) > 0)
      .reduce((s, e) => s + toNum(e.net_payout), 0);

    const totalLiabilities = payablesToSuppliers + openPayrollDue;
    const netWorth = cashBalance + receivables + creditAtSuppliers - totalLiabilities;

    // تنبيهات المواعيد والنواقص
    const today = todayISO();
    const dueSoonInvoices = supInvoices.filter(
      (i) =>
        i.due_date &&
        i.doc_type !== "return" &&
        toNum(i.total_amount) > toNum(i.paid_now) &&
        i.due_date <= today
    );
    const dueSoonPayments = payments.filter(
      (p) => p.payment_type === "scheduled" && !p.paid_at && p.due_date && p.due_date <= today
    );
    const lowStockItems = invItems.filter((item) => {
      const qty = toNum(item.stock_qty ?? item.current_stock ?? 0);
      const minQty = toNum(item.min_stock_qty ?? item.min_stock ?? 0);
      return qty <= minQty;
    });
    const openWeeksCount = payrollWeeks.filter((w) => !w.is_closed).length;

    root.innerHTML = `
      <div class="grid-cards">
        <div class="stat-card" onclick="location.href='clients.html'">
          <div class="stat-label">عدد العملاء</div>
          <div class="stat-value">${clients.length}</div>
          <div class="stat-sub">إجمالي العملاء المسجلين</div>
        </div>

        <div class="stat-card" onclick="location.href='projects.html'">
          <div class="stat-label">عدد المشاريع</div>
          <div class="stat-value">${projects.length}</div>
          <div class="stat-sub">شغال: ${activeProjects} | مكتمل/مؤرشف: ${completedProjects}</div>
        </div>

        <div class="stat-card" onclick="location.href='work-orders.html'">
          <div class="stat-label">أوامر الشغل</div>
          <div class="stat-value">${openWOs} مفتوح</div>
          <div class="stat-sub">تم التسليم: ${deliveredWOs} من أصل ${workOrders.length}</div>
        </div>

        <div class="stat-card" onclick="location.href='treasury.html'">
          <div class="stat-label">الفلوس اللي في الخزنة</div>
          <div class="stat-value" style="color:var(--success);">${formatMoney(cashBalance)}</div>
          <div class="stat-sub">داخل: ${formatMoney(cashIn)} | خارج: ${formatMoney(cashOut)}</div>
        </div>

        <div class="stat-card" onclick="location.href='projects.html'">
          <div class="stat-label">آجل الشركة (لينا بره)</div>
          <div class="stat-value" style="color:var(--primary);">${formatMoney(receivables)}</div>
          <div class="stat-sub">إجمالي الأوامر: ${formatMoney(totalWOValue)} | محصّل: ${formatMoney(collectedFromClients)}</div>
        </div>

        <div class="stat-card" onclick="location.href='suppliers.html'">
          <div class="stat-label">اللي على الشركة (علينا بره)</div>
          <div class="stat-value" style="color:var(--danger);">${formatMoney(totalLiabilities)}</div>
          <div class="stat-sub">موردين: ${formatMoney(payablesToSuppliers)} | مرتبات مفتوحة: ${formatMoney(openPayrollDue)}</div>
        </div>

        <div class="stat-card">
          <div class="stat-label">الصافي اللحظي للشركة</div>
          <div class="stat-value" style="color:${netWorth >= 0 ? "var(--success)" : "var(--danger)"};">${formatMoney(netWorth)}</div>
          <div class="stat-sub">رصيد لنا عند الموردين: ${formatMoney(creditAtSuppliers)}</div>
        </div>
      </div>

      <div class="form-grid" style="margin-bottom:20px;">
        <div class="panel" style="margin:0;">
          <h3 class="panel-title" style="margin-bottom:10px;">مواعيد التحصيل والسداد المستحقة/المتأخرة</h3>
          <div style="font-size:0.9rem;color:var(--muted);margin-bottom:10px;">
            فواتير موردين مستحقة: <strong style="color:var(--danger);">${dueSoonInvoices.length}</strong> |
            دفعات عملاء مستحقة: <strong style="color:var(--warning);">${dueSoonPayments.length}</strong>
          </div>
          ${
            dueSoonInvoices
              .map(
                (i) =>
                  `<div style="padding:6px 0;border-bottom:1px solid var(--border);font-size:0.86rem;">فاتورة مورد <span class="ltr-code">${escapeHtml(i.invoice_number || "-")}</span> — استحقاق: <span class="ltr-code">${escapeHtml(i.due_date)}</span> — متبقي: ${formatMoney(toNum(i.total_amount) - toNum(i.paid_now))}</div>`
              )
              .join("") ||
            `<div style="color:var(--muted);font-size:0.86rem;">لا توجد فواتير موردين متأخرة اليوم.</div>`
          }
        </div>

        <div class="panel" style="margin:0;">
          <h3 class="panel-title" style="margin-bottom:10px;">حالة المرتبات ونواقص المخزن</h3>
          <div style="margin-bottom:10px;">
            <span class="badge ${openWeeksCount > 0 ? "badge-warning" : "badge-success"}">
              ${openWeeksCount > 0 ? `يوجد ${openWeeksCount} أسبوع مرتبات مفتوح` : "جميع أسابيع المرتبات مقفولة"}
            </span>
          </div>
          <div style="font-size:0.9rem;font-weight:700;margin-bottom:6px;">أصناف مخزن وصلت للحد الأدنى (${lowStockItems.length}):</div>
          ${
            lowStockItems
              .map((it) => {
                const qty = it.stock_qty ?? it.current_stock ?? 0;
                const minQty = it.min_stock_qty ?? it.min_stock ?? 0;
                return `<div style="padding:5px 0;border-bottom:1px solid var(--border);font-size:0.86rem;color:var(--warning);">${escapeHtml(it.name)}: متبقي ${escapeHtml(qty)} ${escapeHtml(it.unit || "")} (الحد الأدنى ${escapeHtml(minQty)})</div>`;
              })
              .join("") || `<div style="color:var(--muted);font-size:0.86rem;">مخزون الخامات مطمئن.</div>`
          }
        </div>
      </div>

      <div class="panel">
        <h3 class="panel-title">آخر مراحل التنفيذ المنجزة في الورشة</h3>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>المرحلة</th><th>الحالة</th><th>وقت الإنهاء</th></tr>
            </thead>
            <tbody>
              ${
                stages
                  .map(
                    (s) =>
                      `<tr><td>${escapeHtml(s.stage_name)}</td><td><span class="badge badge-success">تم</span></td><td class="ltr-code">${s.completed_at ? escapeHtml(new Date(s.completed_at).toLocaleString("ar-EG")) : "-"}</td></tr>`
                  )
                  .join("") ||
                `<tr><td colspan="3" style="color:var(--muted);">لا توجد مراحل منجزة مسجلة بعد.</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </div>
    `;
  } catch (err) {
    root.innerHTML = `<div class="alert-box alert-error">تعذر تحميل لوحة التحكم: ${escapeHtml(err?.message || err)}</div>`;
  }
}
