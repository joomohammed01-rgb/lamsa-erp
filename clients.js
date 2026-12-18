function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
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
              <td>${escapeHtml(c.client_type || "-")}</td>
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
