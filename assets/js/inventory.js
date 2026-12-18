import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";
import { formatMoney } from "./formatters.js";

const ctx = await initSession({ allowedRoles: ["owner", "accounting", "technician"], pageTitle: "المخزن" });
let items = [];

const canSeePrices = ctx && (ctx.profile.role === "owner" || ctx.profile.role === "accounting");
const canManage = ctx && (ctx.profile.role === "owner" || ctx.profile.role === "accounting");

if (ctx) {
  if (!canManage) {
    document.getElementById("addItemBtn")?.style.setProperty("display", "none");
  }
  document.getElementById("invSearch")?.addEventListener("input", renderTable);
  await loadInventory();
}

function showMsg(text, isErr = false) {
  const el = document.getElementById("invMsg");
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

async function loadInventory() {
  const { data, error } = await supabase.from("inventory_items").select("*").order("name", { ascending: true });
  if (error) {
    showMsg(error.message, true);
    items = [];
  } else {
    items = data || [];
  }
  renderTable();
}

window.__deleteInvItem = async (id, name) => {
  if (!canManage) return showMsg("ليس لديك صلاحية حذف الصنف.", true);
  if (!confirm(`هل أنت متأكد من حذف الصنف (${name})؟`)) return;
  const { error } = await supabase.from("inventory_items").delete().eq("id", id);
  if (error) return showMsg(error.message, true);

  await logAudit(ctx.profile, "حذف صنف من المخزن", "inventory_items", id, { name });
  showMsg("تم حذف الصنف بنجاح.");
  await loadInventory();
};

function renderTable() {
  const q = (document.getElementById("invSearch")?.value || "").trim().toLowerCase();
  const filtered = items.filter((it) => {
    const name = String(it.name || "").toLowerCase();
    const unit = String(it.unit || "").toLowerCase();
    return !q || name.includes(q) || unit.includes(q);
  });

  const wrap = document.getElementById("inventoryTableWrap");
  if (!wrap) return;

  const colCount = canSeePrices ? 6 : 5;
  const rowsHtml = filtered.length
    ? filtered.map((it) => {
        const qty = Number(it.quantity || 0);
        const minQty = Number(it.min_quantity || 0);
        const isLow = qty <= minQty;
        const unitCost = Number(it.unit_cost || 0);
        const safeJsId = JSON.stringify(String(it.id || ""));
        const safeJsName = JSON.stringify(String(it.name || ""));
        return `
          <tr>
            <td><strong>${escapeHtml(it.name || "-")}</strong></td>
            <td>${escapeHtml(it.unit || "-")}</td>
            <td><span class="badge ${isLow ? "badge-danger" : "badge-success"}">${qty}</span></td>
            <td>${minQty}</td>
            ${canSeePrices ? `<td style="font-weight:700;">${formatMoney(unitCost)}</td>` : ""}
            <td>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <a class="btn btn-secondary btn-sm" href="./inventory-issue.html?item_id=${encodeURIComponent(it.id)}">صرف</a>
                ${canManage ? `<a class="btn btn-ghost btn-sm" href="./inventory-add.html?id=${encodeURIComponent(it.id)}">تعديل</a>` : ""}
                ${canManage ? `<button type="button" class="btn btn-danger btn-sm" onclick='window.__deleteInvItem(${safeJsId}, ${safeJsName})'>حذف</button>` : ""}
              </div>
            </td>
          </tr>
        `;
      }).join("")
    : `
      <tr>
        <td colspan="${colCount}" style="text-align:center;color:var(--muted);padding:18px;">لا توجد أصناف مسجلة في المخزن.</td>
      </tr>
    `;

  wrap.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>الخامة</th>
            <th>الوحدة</th>
            <th>الرصيد الحالي</th>
            <th>الحد الأدنى</th>
            ${canSeePrices ? `<th>التكلفة</th>` : ""}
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
