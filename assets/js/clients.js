import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";

let allClients = [];
let sessionCtx = null;

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function showMessage(message, type = "info") {
  const box = document.getElementById("clientMsg");
  if (!box) return;
  box.textContent = message;
  box.className = `alert-box alert-${type}`;
  box.style.display = "block";
}

function clearMessage() {
  const box = document.getElementById("clientMsg");
  if (!box) return;
  box.textContent = "";
  box.style.display = "none";
}

function formatClientType(type) {
  if (type === "manufacturing") return "تصنيع";
  if (type === "full_product") return "منتج كامل";
  return type || "-";
}

function renderClientsTable(rows = []) {
  const wrap = document.getElementById("clientsTableWrap");
  if (!wrap) return;

  const bodyHtml = rows.length
    ? rows
        .map((c) => {
          const jsId = JSON.stringify(String(c.id));
          const jsName = JSON.stringify(String(c.name || ""));
          return `
            <tr>
              <td class="ltr-code"><strong>${escapeHtml(c.code || "-")}</strong></td>
              <td>${escapeHtml(c.name || "-")}</td>
              <td>${escapeHtml(formatClientType(c.client_type))}</td>
              <td class="ltr-code">${escapeHtml(c.phone || "-")}</td>
              <td class="ltr-code">${escapeHtml(c.email || "-")}</td>
              <td>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  <button type="button" class="btn btn-ghost btn-sm" onclick='window.__editClient(${jsId})'>تعديل</button>
                  <button type="button" class="btn btn-danger btn-sm" onclick='window.__deleteClient(${jsId}, ${jsName})'>حذف</button>
                </div>
              </td>
            </tr>
          `;
        })
        .join("")
    : `
      <tr>
        <td colspan="6" style="text-align:center;color:var(--muted);padding:18px;">لا يوجد عملاء مطابقون.</td>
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
        <tbody>${bodyHtml}</tbody>
      </table>
    </div>
  `;
}

function applyFilter() {
  const q = (document.getElementById("clientSearch")?.value || "").trim().toLowerCase();
  if (!q) {
    renderClientsTable(allClients);
    return;
  }

  const filtered = allClients.filter((c) => {
    const haystack = [
      c.code,
      c.name,
      c.client_type,
      formatClientType(c.client_type),
      c.phone,
      c.email,
      c.company_name,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });

  renderClientsTable(filtered);
}

async function loadClients() {
  clearMessage();
  const wrap = document.getElementById("clientsTableWrap");
  if (wrap) {
    wrap.innerHTML = `<div style="color:var(--muted);padding:14px;">جاري تحميل العملاء...</div>`;
  }

  try {
    const { data, error } = await supabase
      .from("clients")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      showMessage(`تعذر تحميل قائمة العملاء: ${error.message}`, "error");
      renderClientsTable([]);
      return;
    }

    allClients = Array.isArray(data) ? data : [];
    applyFilter();
  } catch (err) {
    showMessage(`حدث خطأ غير متوقع أثناء تحميل العملاء: ${err?.message || err}`, "error");
    renderClientsTable([]);
  }
}

window.__editClient = (id) => {
  window.location.href = `./client-form.html?id=${encodeURIComponent(id)}`;
};

window.__deleteClient = async (id, name) => {
  const confirmed = window.confirm(`هل أنت متأكد من حذف العميل "${name || id}"؟`);
  if (!confirmed) return;

  clearMessage();
  const { error } = await supabase.from("clients").delete().eq("id", id);
  if (error) {
    showMessage(`تعذر حذف العميل: ${error.message}`, "error");
    return;
  }

  await logAudit(sessionCtx?.profile, "delete", "client", id, { name });
  showMessage("تم حذف العميل بنجاح.", "success");
  await loadClients();
};

const ctx = await initSession({
  allowedRoles: ["owner", "accounting"],
  pageTitle: "العملاء",
});

if (ctx) {
  sessionCtx = ctx;
  document.getElementById("clientSearch")?.addEventListener("input", applyFilter);
  await loadClients();
}
