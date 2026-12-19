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

if (ctx) {
  bindTableEvents();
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

function fmtMoney(n) {
  return `${Number(n || 0).toLocaleString("ar-EG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ج.م`;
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
    const isOut = tx.direction === "out" || tx.direction === "expense";
    const amt = Number(tx.amount || 0);
    if (isOut) totalOut += amt;
    else totalIn += amt;
  }

  const balance = totalIn - totalOut;

  const inEl = document.getElementById("totalInEl");
  const outEl = document.getElementById("totalOutEl");
  const balEl = document.getElementById("currentBalanceEl");
  if (inEl) inEl.textContent = fmtMoney(totalIn);
  if (outEl) outEl.textContent = fmtMoney(totalOut);
  if (balEl) balEl.textContent = fmtMoney(balance);

  const wrap = document.getElementById("treasuryTableWrap");
  if (!wrap) return;

  const rowsHtml = transactions.length
    ? transactions
        .map((tx) => {
          const isOut = tx.direction === "out" || tx.direction === "expense";
          const dateStr = tx.created_at
            ? new Date(tx.created_at).toLocaleDateString("ar-EG")
            : "-";
          const catStr = tx.category || tx.direction || "-";
          const descStr = tx.description || "-";
          const amtStr = `${isOut ? "-" : "+"}${fmtMoney(Math.abs(Number(tx.amount || 0)))}`;

          return `
            <tr data-id="${escapeHtml(tx.id)}">
              <td class="ltr-code">${escapeHtml(dateStr)}</td>
              <td><span class="badge ${isOut ? "badge-danger" : "badge-success"}">${escapeHtml(catStr)}</span></td>
              <td>${escapeHtml(descStr)}</td>
              <td class="ltr-code" style="font-weight:700;color:${isOut ? "var(--danger, #dc2626)" : "var(--success)"}">${escapeHtml(amtStr)}</td>
              <td>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  ${
                    canManage
                      ? `<a class="btn btn-ghost btn-sm" href="./treasury-form.html?id=${encodeURIComponent(tx.id)}">تعديل</a>`
                      : ""
                  }
                  ${
                    canManage
                      ? `<button type="button" class="btn btn-danger btn-sm del-tx-btn" data-id="${escapeHtml(tx.id)}">حذف</button>`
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
        <td colspan="5" style="text-align:center;color:var(--muted);padding:18px;">لا توجد حركات مسجلة في الخزنة.</td>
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
    if (!btn) return;
    if (!canManage) return showMsg("ليس لديك صلاحية حذف الحركة.", true);

    const id = btn.dataset.id;
    if (!id) return;

    if (!confirm("هل أنت متأكد من حذف هذه الحركة المالية؟ سيتم تحديث رصيد الخزنة.")) return;

    btn.disabled = true;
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
  });
}
