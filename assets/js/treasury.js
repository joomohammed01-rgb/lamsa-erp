import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";

const ctx = await initSession({
  allowedRoles: ["owner", "accounting"],
  pageTitle: "الخزنة",
});

const canManage = Boolean(
  ctx && (ctx.profile?.role === "owner" || ctx.profile?.role === "accounting")
);

let transactions = [];
let isDeleting = false;

if (ctx) {
  bindTableEvents();
  renderLoadingRow();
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

function toNum(val) {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

function isOutDirection(dir) {
  return ["out", "expense", "withdraw", "debit"].includes(
    String(dir || "").toLowerCase()
  );
}

function fmtMoney(n) {
  return `${toNum(n).toLocaleString("ar-EG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ج.م`;
}

function renderLoadingRow() {
  const wrap = document.getElementById("treasuryTableWrap");
  if (!wrap) return;
  wrap.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>التاريخ</th>
            <th>التصنيف</th>
            <th>البيان</th>
            <th>المبلغ</th>
            <th>الرصيد بعد الحركة</th>
            <th>الإجراءات</th>
          </tr>
        </thead>
        <tbody id="treasuryTbody">
          <tr>
            <td colspan="6" style="text-align:center;color:var(--muted);padding:18px;">جاري تحميل حركات الخزنة...</td>
          </tr>
        </tbody>
      </table>
    </div>
  `;
}

async function loadTreasury() {
  const { data, error } = await supabase
    .from("treasury_transactions")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    showMsg(error.message || "تعذر تحميل حركات الخزنة.", true);
    transactions = [];
  } else {
    transactions = Array.isArray(data) ? data : [];
  }

  renderStatsAndTable();
}

function renderStatsAndTable() {
  let totalIn = 0;
  let totalOut = 0;

  for (const tx of transactions) {
    const amt = Math.abs(toNum(tx.amount));
    if (isOutDirection(tx.direction)) totalOut += amt;
    else totalIn += amt;
  }

  const balance = totalIn - totalOut;

  const inEl = document.getElementById("totalInEl");
  const outEl = document.getElementById("totalOutEl");
  const balEl = document.getElementById("currentBalanceEl");
  if (inEl) inEl.textContent = fmtMoney(totalIn);
  if (outEl) outEl.textContent = fmtMoney(totalOut);
  if (balEl) {
    balEl.textContent = fmtMoney(balance);
    balEl.style.color = balance >= 0 ? "var(--success)" : "var(--danger, #dc2626)";
  }

  const wrap = document.getElementById("treasuryTableWrap");
  if (!wrap) return;

  // حساب الرصيد التراكمي من الأقدم للأحدث ثم عرضه بنفس ترتيب الجدول
  let running = 0;
  const balancesByIndex = new Array(transactions.length);
  for (let i = transactions.length - 1; i >= 0; i -= 1) {
    const tx = transactions[i];
    const amt = Math.abs(toNum(tx.amount));
    running += isOutDirection(tx.direction) ? -amt : amt;
    balancesByIndex[i] = running;
  }

  const rowsHtml = transactions.length
    ? transactions
        .map((tx, idx) => {
          const isOut = isOutDirection(tx.direction);
          const absAmt = Math.abs(toNum(tx.amount));
          const dateStr = tx.created_at
            ? new Date(tx.created_at).toLocaleDateString("ar-EG")
            : "-";
          const catStr = tx.category || tx.direction || "-";
          const descStr = tx.description || "-";
          const amtStr = `${isOut ? "-" : "+"}${fmtMoney(absAmt)}`;
          const afterBalance = balancesByIndex[idx];
          const hasId = Boolean(tx.id);
          const safeId = escapeHtml(tx.id || "");
          const editHref = hasId
            ? `./treasury-form.html?id=${encodeURIComponent(tx.id)}`
            : "";

          return `
            <tr data-id="${safeId}">
              <td class="ltr-code">${escapeHtml(dateStr)}</td>
              <td><span class="badge ${isOut ? "badge-danger" : "badge-success"}">${escapeHtml(catStr)}</span></td>
              <td>${escapeHtml(descStr)}</td>
              <td class="ltr-code" style="font-weight:700;color:${isOut ? "var(--danger, #dc2626)" : "var(--success)"}">${escapeHtml(amtStr)}</td>
              <td class="ltr-code" style="font-weight:600;color:${afterBalance >= 0 ? "var(--text, inherit)" : "var(--danger, #dc2626)"}">${escapeHtml(fmtMoney(afterBalance))}</td>
              <td>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  ${
                    canManage && hasId
                      ? `<a class="btn btn-ghost btn-sm" href="${editHref}">تعديل</a>`
                      : ""
                  }
                  ${
                    canManage && hasId
                      ? `<button type="button" class="btn btn-danger btn-sm del-tx-btn" data-id="${safeId}">حذف</button>`
                      : ""
                  }
                </div>
              </td>
            </tr>
          `;
        })
        .join("")
    : `
      <tr>
        <td colspan="6" style="text-align:center;color:var(--muted);padding:18px;">لا توجد حركات مسجلة في الخزنة.</td>
      </tr>
    `;

  wrap.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>التاريخ</th>
            <th>التصنيف</th>
            <th>البيان</th>
            <th>المبلغ</th>
            <th>الرصيد بعد الحركة</th>
            <th>الإجراءات</th>
          </tr>
        </thead>
        <tbody id="treasuryTbody">
          ${rowsHtml}
        </tbody>
      </table>
    </div>
  `;
}

function bindTableEvents() {
  const wrap = document.getElementById("treasuryTableWrap");
  if (!wrap || wrap.dataset.bound === "1") return;
  wrap.dataset.bound = "1";

  wrap.addEventListener("click", async (e) => {
    const btn = e.target.closest(".del-tx-btn");
    if (!btn || isDeleting) return;
    if (!canManage) return showMsg("ليس لديك صلاحية حذف الحركة.", true);

    const id = btn.dataset.id;
    if (!id) return;

    if (!confirm("هل أنت متأكد من حذف هذه الحركة المالية؟ سيتم تحديث رصيد الخزنة.")) return;

    isDeleting = true;
    btn.disabled = true;

    try {
      const { error } = await supabase
        .from("treasury_transactions")
        .delete()
        .eq("id", id);

      if (error) {
        showMsg("تعذر حذف الحركة: " + error.message, true);
        btn.disabled = false;
        return;
      }

      try {
        await logAudit(ctx.profile, "حذف حركة خزنة", "treasury_transactions", id, {});
      } catch {
        // تجاهل خطأ سجل المراجعة حتى لا يعطل التحديث
      }

      showMsg("تم حذف الحركة المالية بنجاح.");
      await loadTreasury();
    } finally {
      isDeleting = false;
    }
  });
}
