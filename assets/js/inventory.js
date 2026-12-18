import { supabase } from "./config.js";
import { initSession } from "./auth-guard.js";
import { formatMoney } from "./formatters.js";

const ctx = await initSession({ allowedRoles: ["owner", "accounting"], pageTitle: "الخزنة" });
let transactions = [];

const CATEGORY_LABELS = {
  vault_deposit: "إيداع خزينة",
  client_collection: "تحصيل عميل",
  general_expense: "مصروف عام",
  employee_advance: "سلفة موظف",
  supplier_payment: "سداد مورد",
};

if (ctx) {
  await loadTreasury();
}

function showMsg(text, isErr = false) {
  const el = document.getElementById("treasuryMsg");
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

async function loadTreasury() {
  const { data, error } = await supabase
    .from("treasury_transactions")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    showMsg(error.message, true);
    transactions = [];
  } else {
    transactions = data || [];
  }

  let totalIn = 0;
  let totalOut = 0;
  for (const t of transactions) {
    const amt = Number(t.amount || 0);
    if (t.direction === "in") totalIn += amt;
    else totalOut += amt;
  }

  document.getElementById("totalInEl").textContent = formatMoney(totalIn);
  document.getElementById("totalOutEl").textContent = formatMoney(totalOut);
  document.getElementById("currentBalanceEl").textContent = formatMoney(totalIn - totalOut);

  renderTable();
}

function formatDateOnly(iso) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return d.toLocaleDateString("ar-EG");
}

function renderTable() {
  const wrap = document.getElementById("treasuryTableWrap");
  if (!wrap) return;

  const rowsHtml = transactions.length
    ? transactions.map((t) => {
        const isIn = t.direction === "in";
        const typeText = isIn
          ? `داخل (إيداع) — ${CATEGORY_LABELS[t.category] || t.category || ""}`
          : `خارج (مصروف) — ${CATEGORY_LABELS[t.category] || t.category || ""}`;
        return `
          <tr>
            <td class="ltr-code">${escapeHtml(formatDateOnly(t.created_at))}</td>
            <td><span class="badge ${isIn ? "badge-success" : "badge-danger"}">${escapeHtml(typeText)}</span></td>
            <td>${escapeHtml(t.description || "-")}</td>
            <td style="font-weight:800;color:${isIn ? "var(--success)" : "var(--danger, #dc2626)"};">${formatMoney(t.amount || 0)}</td>
          </tr>
        `;
      }).join("")
    : `
      <tr>
        <td colspan="4" style="text-align:center;color:var(--muted);padding:18px;">لا توجد حركات مالية مسجلة.</td>
      </tr>
    `;

  wrap.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>التاريخ</th>
            <th>النوع</th>
            <th>البيان</th>
            <th>المبلغ</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
    </div>
  `;
}
