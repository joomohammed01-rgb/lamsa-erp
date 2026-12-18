import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";
import { formatMoney } from "./formatters.js";

const ctx = await initSession({ allowedRoles: ["owner", "accounting", "technician"], pageTitle: "كتالوج التسعير" });
let products = [];

const canManage = ctx && (ctx.profile.role === "owner" || ctx.profile.role === "accounting");
const TYPE_LABELS = {
  piece: "بالقطعة",
  meter: "بالمتر",
  letters_50cm: "حروف بارزة (كل 50 سم)",
};

if (ctx) {
  if (!canManage) {
    document.getElementById("addProductBtn")?.style.setProperty("display", "none");
  }
  document.getElementById("pricingSearch")?.addEventListener("input", renderTable);
  await loadProducts();
}

function showMsg(text, isErr = false) {
  const el = document.getElementById("pricingMsg");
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

async function loadProducts() {
  const { data, error } = await supabase.from("pricing_items").select("*").order("name", { ascending: true });
  if (error) {
    showMsg(error.message, true);
    products = [];
  } else {
    products = data || [];
  }
  renderTable();
}

window.__deleteProduct = async (id, name) => {
  if (!canManage) return showMsg("ليس لديك صلاحية حذف المنتج.", true);
  if (!confirm(`هل أنت متأكد من حذف المنتج (${name})؟`)) return;
  const { error } = await supabase.from("pricing_items").delete().eq("id", id);
  if (error) return showMsg(error.message, true);

  await logAudit(ctx.profile, "حذف منتج من التسعير", "pricing_items", id, { name });
  showMsg("تم حذف المنتج بنجاح.");
  await loadProducts();
};

function renderTable() {
  const q = (document.getElementById("pricingSearch")?.value || "").trim().toLowerCase();
  const filtered = products.filter((p) => {
    const name = String(p.name || "").toLowerCase();
    const typeText = String(TYPE_LABELS[p.pricing_type] || p.pricing_type || "").toLowerCase();
    return !q || name.includes(q) || typeText.includes(q);
  });

  const wrap = document.getElementById("pricingTableWrap");
  if (!wrap) return;

  const rowsHtml = filtered.length
    ? filtered.map((p) => {
        const safeJsId = JSON.stringify(String(p.id || ""));
        const safeJsName = JSON.stringify(String(p.name || ""));
        return `
          <tr>
            <td><strong>${escapeHtml(p.name || "-")}</strong></td>
            <td>${escapeHtml(TYPE_LABELS[p.pricing_type] || p.pricing_type || "-")}</td>
            <td style="font-weight:700;color:var(--success);">${formatMoney(p.unit_price || 0)}</td>
            <td>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                ${canManage ? `<a class="btn btn-ghost btn-sm" href="./pricing-form.html?id=${encodeURIComponent(p.id)}">تعديل</a>` : ""}
                ${canManage ? `<button type="button" class="btn btn-danger btn-sm" onclick='window.__deleteProduct(${safeJsId}, ${safeJsName})'>حذف</button>` : ""}
              </div>
            </td>
          </tr>
        `;
      }).join("")
    : `
      <tr>
        <td colspan="4" style="text-align:center;color:var(--muted);padding:18px;">لا توجد منتجات مسجلة في كتالوج التسعير.</td>
      </tr>
    `;

  wrap.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>المنتج</th>
            <th>طريقة الحساب</th>
            <th>السعر الافتراضي</th>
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
