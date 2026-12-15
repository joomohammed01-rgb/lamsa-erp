import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";

const ctx = await initSession({ allowedRoles: ["owner", "accounting"], pageTitle: "العملاء" });
let clients = [];

const CLIENT_TYPE_LABELS = {
  manufacturing: "تصنيع",
  full_product: "منتج كامل",
};

if (ctx) {
  document.getElementById("clientSearch")?.addEventListener("input", renderTable);
  await loadClients();
}

function showMsg(text, isErr = false) {
  const el = document.getElementById("clientMsg");
  if (!el) return;
  el.textContent = text;
  el.className = `alert-box ${isErr ? "alert-error" : "alert-ok"}`;
  el.style.display = "block";
}

async function loadClients() {
  const { data, error } = await supabase.from("clients").select("*").order("created_at", { ascending: false });
  if (error) {
    showMsg(error.message, true);
    clients = [];
  } else {
    clients = data || [];
  }
  renderTable();
}

window.__showClientDetails = (clientId) => {
  const c = clients.find((x) => String(x.id) === String(clientId));
  if (!c) return;
  const wrap = document.getElementById("clientsTableWrap");
  if (!wrap) return;

  const existing = document.getElementById("clientDetailsCard");
  if (existing) existing.remove();

  const card = document.createElement("div");
  card.id = "clientDetailsCard";
  card.className = "panel";
  card.style.marginTop = "14px";
  card.innerHTML = `
    <div class="panel-header">
      <h3 class="panel-title">تفاصيل العميل: ${c.name || "-"}</h3>
      <button type="button" class="btn btn-ghost btn-sm" id="closeClientDetailsBtn">إغلاق</button>
    </div>
    <div style="display:grid;gap:8px;font-size:0.95rem;">
      <div><strong>كود العميل:</strong> <span class="ltr-code">${c.code || "-"}</span></div>
      <div><strong>اسم العميل:</strong> ${c.name || "-"}</div>
      <div><strong>نوع العميل:</strong> ${CLIENT_TYPE_LABELS[c.client_type] || c.client_type || "-"}</div>
      <div><strong>رقم العميل:</strong> <span class="ltr-code">${c.phone || "-"}</span></div>
      <div><strong>العنوان:</strong> ${c.address || "-"}</div>
      <div><strong>اسم الشركة:</strong> ${c.company_name || "-"}</div>
      <div><strong>إيميل:</strong> <span class="ltr-code">${c.email || "-"}</span></div>
    </div>
  `;
  wrap.appendChild(card);
  card.scrollIntoView({ behavior: "smooth", block: "nearest" });
  document.getElementById("closeClientDetailsBtn")?.addEventListener("click", () => card.remove());
};

window.__deleteClient = async (clientId, clientName) => {
  if (!confirm(`هل أنت متأكد من حذف العميل (${clientName})؟`)) return;
  const { error } = await supabase.from("clients").delete().eq("id", clientId);
  if (error) return showMsg(error.message, true);

  await logAudit(ctx.profile, "حذف عميل", "clients", clientId, { name: clientName });
  showMsg("تم حذف العميل بنجاح.");
  await loadClients();
};

function renderTable() {
  const q = (document.getElementById("clientSearch")?.value || "").trim().toLowerCase();
  const filtered = clients.filter((c) => {
    const code = String(c.code || "").toLowerCase();
    const name = String(c.name || "").toLowerCase();
    const typeLabel = String(CLIENT_TYPE_LABELS[c.client_type] || c.client_type || "").toLowerCase();
    const phone = String(c.phone || "").toLowerCase();
    const email = String(c.email || "").toLowerCase();
    return !q || code.includes(q) || name.includes(q) || typeLabel.includes(q) || phone.includes(q) || email.includes(q);
  });

  const wrap = document.getElementById("clientsTableWrap");
  if (!wrap) return;

  const rowsHtml = filtered.length
    ? filtered.map((c) => `
        <tr>
          <td class="ltr-code"><strong>${c.code || "-"}</strong></td>
          <td><strong>${c.name || "-"}</strong></td>
          <td>${CLIENT_TYPE_LABELS[c.client_type] || c.client_type || "-"}</td>
          <td class="ltr-code">${c.phone || "-"}</td>
          <td class="ltr-code">${c.email || "-"}</td>
          <td>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <a class="btn btn-ghost btn-sm" href="./client-form.html?id=${c.id}">تعديل</a>
              <button type="button" class="btn btn-danger btn-sm" onclick="window.__deleteClient('${c.id}', '${c.name || ""}')">حذف</button>
              <button type="button" class="btn btn-info btn-sm" onclick="window.__showClientDetails('${c.id}')">تفاصيل</button>
            </div>
          </td>
        </tr>
      `).join("")
    : `
      <tr>
        <td colspan="6" style="text-align:center;color:var(--muted);padding:18px;">لا يوجد عملاء مسجلون.</td>
      </tr>
    `;

  wrap.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>كود العميل</th>
            <th>اسم العميل</th>
            <th>نوع العميل</th>
            <th>رقم العميل</th>
            <th>إيميل</th>
            <th>إجراءات</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
    </div>
  `;
}
