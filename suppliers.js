import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";
import { formatMoney } from "./formatters.js";

function safeTodayISO() {
  try {
    return new Date().toISOString().slice(0, 10);
  } catch (_) {
    return "";
  }
}

const ctx = await initSession({ allowedRoles: ["owner", "accounting"], pageTitle: "الموردين" });
let suppliers = [], invoices = [], payments = [], invItems = [];

if (ctx) {
  document.getElementById("addSupplierForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const row = {
      name: document.getElementById("supName").value.trim(),
      supply_type: document.getElementById("supType").value.trim(),
      phone: document.getElementById("supPhone").value.trim(),
      notes: document.getElementById("supNotes").value.trim(),
    };
    const { data, error } = await supabase.from("suppliers").insert(row).select().single();
    if (!error && data) {
      await logAudit(ctx.profile, "إضافة مورد", "suppliers", data.id, row);
      e.target.reset();
      await loadSuppliers();
    }
  });
  await loadSuppliers();
}

function calcSupplierBalance(supId) {
  const supInvs = invoices.filter((i) => i.supplier_id === supId);
  const supPays = payments.filter((p) => p.supplier_id === supId);

  const invTotal = supInvs.filter((i) => i.doc_type !== "return").reduce((s, i) => s + Number(i.total_amount || 0), 0);
  const retTotal = supInvs.filter((i) => i.doc_type === "return").reduce((s, i) => s + Number(i.total_amount || 0), 0);
  const paidNowTotal = supInvs.filter((i) => i.doc_type !== "return").reduce((s, i) => s + Number(i.paid_now || 0), 0);
  const extraPays = supPays.reduce((s, p) => s + Number(p.amount || 0), 0);

  const net = (invTotal - retTotal) - (paidNowTotal + extraPays);
  const dueDates = supInvs
    .filter((i) => i.due_date && i.doc_type !== "return" && Number(i.total_amount) > Number(i.paid_now))
    .map((i) => i.due_date)
    .sort();

  return {
    owedToSupplier: net > 0 ? net : 0,
    owedBySupplier: net < 0 ? Math.abs(net) : 0,
    nextDue: dueDates[0] || "-",
    supInvs,
    supPays,
  };
}

async function loadSuppliers() {
  try {
    const [{ data: s }, { data: i }, { data: p }, { data: it }] = await Promise.all([
      supabase.from("suppliers").select("*").order("name"),
      supabase.from("supplier_invoices").select("*").order("created_at", { ascending: false }),
      supabase.from("supplier_payments").select("*").order("created_at", { ascending: false }),
      supabase.from("inventory_items").select("*").order("name"),
    ]);
    suppliers = Array.isArray(s) ? s : [];
    invoices = Array.isArray(i) ? i : [];
    payments = Array.isArray(p) ? p : [];
    invItems = Array.isArray(it) ? it : [];
  } catch (_) {
    suppliers = [];
    invoices = [];
    payments = [];
    invItems = [];
  }

  const bodyEl = document.getElementById("suppliersBody");
  if (!bodyEl) return;

  bodyEl.innerHTML = suppliers.map((sup) => {
    const b = calcSupplierBalance(sup.id);
    return `
      <tr>
        <td style="font-weight:700;">${sup.name}</td>
        <td>${sup.supply_type || "-"}</td>
        <td style="color:${b.owedToSupplier > 0 ? "var(--danger)" : "var(--muted)"};font-weight:700;">${formatMoney(b.owedToSupplier)}</td>
        <td style="color:${b.owedBySupplier > 0 ? "var(--success)" : "var(--muted)"};font-weight:700;">${formatMoney(b.owedBySupplier)}</td>
        <td class="ltr-code">${b.nextDue}</td>
        <td><button class="btn btn-ghost btn-sm" onclick="window.__openSupplier('${sup.id}')">كشف الحساب</button></td>
      </tr>
    `;
  }).join("") || `<tr><td colspan="6" style="color:var(--muted);">لا يوجد موردون.</td></tr>`;
}

window.__openSupplier = (supId) => {
  const sup = suppliers.find((x) => x.id === supId);
  if (!sup) return;
  const b = calcSupplierBalance(supId);
  const panel = document.getElementById("supplierStatementPanel");
  if (!panel) return;
  panel.style.display = "block";

  panel.innerHTML = `
    <div class="panel-header">
      <h3 class="panel-title">كشف حساب المورد: ${sup.name}</h3>
      <button class="btn btn-ghost btn-sm" onclick="document.getElementById('supplierStatementPanel').style.display='none'">إغلاق</button>
    </div>

    <div class="grid-cards" style="margin-bottom:16px;">
      <div class="stat-card"><div class="stat-label">علينا للمورد</div><div class="stat-value" style="color:var(--danger);">${formatMoney(b.owedToSupplier)}</div></div>
      <div class="stat-card"><div class="stat-label">لينا عند المورد</div><div class="stat-value" style="color:var(--success);">${formatMoney(b.owedBySupplier)}</div></div>
    </div>

    <h4 style="margin:0 0 10px;">تسجيل فاتورة شراء أو مرتجع</h4>
    <form id="supInvForm" class="form-grid" style="margin-bottom:18px;">
      <div class="form-group">
        <label>النوع</label>
        <select id="docType"><option value="invoice">فاتورة شراء علينا</option><option value="return">مرتجع للمورد (لينا)</option></select>
      </div>
      <div class="form-group"><label>رقم الفاتورة</label><input id="invNum" class="ltr-code" /></div>
      <div class="form-group"><label>إجمالي المبلغ</label><input id="invTotalAmt" type="number" step="0.01" min="0" required /></div>
      <div class="form-group"><label>المدفوع وقتها (يخصم من الخزنة)</label><input id="invPaidNow" type="number" step="0.01" min="0" value="0" /></div>
      <div class="form-group"><label>ميعاد الاستحقاق</label><input id="invDue" type="date" value="${safeTodayISO()}" /></div>
      <div class="form-group">
        <label>إضافة للمخزن (اختياري)</label>
        <select id="invMatId">
          <option value="">-- بدون ربط مخزن --</option>
          ${invItems.map((m) => `<option value="${m.id}">${m.name}</option>`).join("")}
        </select>
      </div>
      <div class="form-group"><label>كمية الخامة</label><input id="invMatQty" type="number" step="0.01" min="0" value="0" /></div>
      <div style="display:flex;align-items:flex-end;"><button type="submit" class="btn btn-primary">حفظ الفاتورة</button></div>
    </form>

    <h4 style="margin:0 0 10px;">تسجيل دفعة / سداد (يخصم من الخزنة)</h4>
    <form id="supPayForm" class="form-grid" style="margin-bottom:18px;">
      <div class="form-group"><label>مبلغ الدفعة</label><input id="paySupAmt" type="number" step="0.01" min="0.01" required /></div>
      <div class="form-group">
        <label>نوع الدفعة</label>
        <select id="paySupKind"><option value="settlement">سداد مستحقات علينا</option><option value="advance">دفعة مقدمة تحت الحساب (لينا)</option></select>
      </div>
      <div class="form-group"><label>ملاحظة</label><input id="paySupNotes" /></div>
      <div style="display:flex;align-items:flex-end;"><button type="submit" class="btn btn-success">صرف الدفعة من الخزنة</button></div>
    </form>

    <div class="table-wrap">
      <table>
        <thead><tr><th>النوع</th><th>رقم الفاتورة</th><th>الإجمالي</th><th>المدفوع وقتها</th><th>الاستحقاق</th></tr></thead>
        <tbody>
          ${b.supInvs.map((x) => `
            <tr>
              <td><span class="badge ${x.doc_type === "return" ? "badge-success" : "badge-warning"}">${x.doc_type === "return" ? "مرتجع" : "فاتورة"}</span></td>
              <td class="ltr-code">${x.invoice_number || "-"}</td>
              <td>${formatMoney(x.total_amount)}</td>
              <td>${formatMoney(x.paid_now)}</td>
              <td class="ltr-code">${x.due_date || "-"}</td>
            </tr>
          `).join("") || `<tr><td colspan="5" style="color:var(--muted);">لا توجد فواتير.</td></tr>`}
        </tbody>
      </table>
    </div>
  `;

  document.getElementById("supInvForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const docType = document.getElementById("docType").value;
    const totalAmount = Number(document.getElementById("invTotalAmt").value);
    const paidNow = docType === "return" ? 0 : Number(document.getElementById("invPaidNow").value || 0);
    const matId = document.getElementById("invMatId").value || null;
    const matQty = Number(document.getElementById("invMatQty").value || 0);

    await supabase.from("supplier_invoices").insert({
      supplier_id: supId,
      invoice_number: document.getElementById("invNum").value.trim(),
      doc_type: docType,
      inventory_item_id: matId,
      inventory_qty: matQty,
      total_amount: totalAmount,
      paid_now: paidNow,
      due_date: document.getElementById("invDue").value || null,
      created_by: ctx.profile.id,
    });

    if (matId && matQty > 0) {
      const mItem = invItems.find((x) => x.id === matId);
      if (mItem) {
        const delta = docType === "return" ? -matQty : matQty;
        await supabase.from("inventory_items").update({ stock_qty: Number(mItem.stock_qty) + delta }).eq("id", matId);
      }
    }

    if (paidNow > 0) {
      await supabase.from("treasury_transactions").insert({
        direction: "out",
        category: "supplier_payment",
        amount: paidNow,
        description: `سداد جزئي/كامل لفاتورة مورد (${sup.name})`,
        supplier_id: supId,
        created_by: ctx.profile.id,
      });
    }

    await logAudit(ctx.profile, "تسجيل فاتورة مورد", "supplier_invoices", supId, { docType, totalAmount, paidNow });
    await loadSuppliers();
    window.__openSupplier(supId);
  });

  document.getElementById("supPayForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const amount = Number(document.getElementById("paySupAmt").value);
    const kind = document.getElementById("paySupKind").value;
    const notes = document.getElementById("paySupNotes").value.trim();

    await supabase.from("supplier_payments").insert({
      supplier_id: supId,
      amount,
      payment_kind: kind,
      notes,
      created_by: ctx.profile.id,
    });

    await supabase.from("treasury_transactions").insert({
      direction: "out",
      category: "supplier_payment",
      amount,
      description: notes || `دفعة للمورد (${sup.name})`,
      supplier_id: supId,
      created_by: ctx.profile.id,
    });

    await logAudit(ctx.profile, "سداد دفعة لمورد", "supplier_payments", supId, { amount, kind });
    await loadSuppliers();
    window.__openSupplier(supId);
  });
};
