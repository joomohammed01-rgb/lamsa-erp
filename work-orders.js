window.__openWoTasks = (woId) => {
  const w = workOrders.find((x) => x.id === woId);
  if (!w) return;
  const stages = stagesByWO[woId] || [];
  const summary = stages.length
    ? stages.map((s, idx) => `${idx + 1}. ${s.stage_name} (${s.status === "completed" ? "مكتملة" : "قيد الانتظار"})`).join(" — ")
    : "سيتم تخصيص المهام الخاصة بهذا الأمر قريبًا.";
  showMsg(`مهام أمر الشغل [${w.wo_number} — ${w.item_name}]: ${summary}`);
};

function renderWorkOrders() {
  const q = document.getElementById("woSearch").value.trim().toLowerCase();
  const statusFilter = document.getElementById("woFilterStatus").value;
  const projMap = Object.fromEntries(projects.map((p) => [p.id, p]));
  const staffMap = Object.fromEntries(staffList.map((s) => [s.id, s]));

  const filtered = workOrders.filter((w) => {
    const p = projMap[w.project_id];
    const matchQ = !q ||
      w.wo_number.toLowerCase().includes(q) ||
      w.item_name.toLowerCase().includes(q) ||
      (p && (p.code.toLowerCase().includes(q) || p.title.toLowerCase().includes(q)));
    const matchSt = !statusFilter || w.status === statusFilter;
    return matchQ && matchSt;
  });

  const listEl = document.getElementById("workOrdersList");

  if (!filtered.length) {
    listEl.innerHTML = `<p style="color:var(--muted);">لا توجد أوامر شغل.</p>`;
    return;
  }

  // 1) جدول الأكواد في الأعلى
  const codesTableHtml = `
    <div class="table-wrap" style="margin-bottom:18px;">
      <table>
        <thead>
          <tr>
            <th>رقم أمر الشغل</th>
            <th>كود المشروع</th>
            <th>البند</th>
            <th>الحالة</th>
            ${canSeePrices ? `<th>الإجمالي</th>` : ""}
          </tr>
        </thead>
        <tbody>
          ${filtered.map((w) => {
            const p = projMap[w.project_id];
            return `
              <tr>
                <td class="ltr-code"><strong>${w.wo_number}</strong></td>
                <td class="ltr-code">${p ? p.code : "-"}</td>
                <td>${w.item_name}</td>
                <td><span class="badge badge-warning">${WO_STATUS_LABELS[w.status] || w.status}</span></td>
                ${canSeePrices ? `<td style="font-weight:700;color:var(--success);">${formatMoney(w.total_price)}</td>` : ""}
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>
    </div>
  `;

  // 2) تفاصيل الأوامر الكاملة أسفل الجدول + زر المهام جنب كل أمر شغل
  const cardsHtml = filtered.map((w) => {
    const p = projMap[w.project_id];
    const assignedNames = (assigneesByWO[w.id] || []).map((uid) => staffMap[uid]?.full_name).filter(Boolean);
    const stages = stagesByWO[w.id] || [];
    const imgs = Array.isArray(w.screenshot_urls) ? w.screenshot_urls : [];

    const stagesHtml = stages.map((st) => {
      const done = st.status === "completed";
      const canComplete = !done && (
        ctx.profile.role === "owner" ||
        ctx.profile.role === "accounting" ||
        (ctx.profile.role === "technician" && ctx.profile.department === st.department)
      );
      return `
        <div style="display:inline-flex;align-items:center;gap:6px;background:var(--bg);border:1px solid var(--border);padding:6px 10px;border-radius:8px;margin:3px;">
          <span class="badge ${done ? "badge-success" : "badge-muted"}">${done ? "✓" : "○"} ${st.stage_name}</span>
          ${canComplete ? `<button class="btn btn-success btn-sm" onclick="window.__completeStage('${w.id}', '${st.id}', '${st.stage_name}')">إتمام ${st.stage_name}</button>` : ""}
        </div>
      `;
    }).join("");

    return `
      <div class="panel" style="background:var(--bg);margin-bottom:14px;">
        <div class="panel-header" style="margin-bottom:10px;">
          <div>
            <span class="badge badge-info ltr-code">${p ? p.code : ""}</span>
            <span class="badge badge-muted ltr-code">${w.wo_number}</span>
            <strong style="font-size:1.05rem;margin-right:6px;">${w.item_name}</strong>
            <span class="badge badge-warning">${WO_STATUS_LABELS[w.status] || w.status}</span>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${canSeePrices ? `<span style="font-weight:800;color:var(--success);align-self:center;">${formatMoney(w.total_price)}</span>` : ""}
            <button type="button" class="btn btn-info btn-sm" onclick="window.__openWoTasks('${w.id}')">المهام</button>
            <button class="btn btn-ghost btn-sm" onclick="window.__editWO('${w.id}')">✎ تعديل</button>
            <a class="btn btn-primary btn-sm" href="work-order-print.html?id=${w.id}">🖨 طباعة A4</a>
          </div>
        </div>

        <div style="font-size:0.88rem;color:var(--muted);margin-bottom:8px;">
          المشروع: ${p ? `${p.title} (${p.client_name})` : "-"} |
          الكمية: ${w.quantity} ${w.pricing_type === "meter" ? `(${w.measured_meters} م)` : "قطعة"} |
          الفريق: ${assignedNames.length ? assignedNames.join("، ") : "غير محدد"}
        </div>

        ${w.description ? `<p style="margin:6px 0 10px;font-size:0.92rem;">${w.description}</p>` : ""}

        ${imgs.length ? `<div class="thumbs-row" style="margin-bottom:10px;">${imgs.map((u) => `<a href="${u}" target="_blank" class="thumb-item"><img src="${u}" alt="اسكرين شوت" /></a>`).join("")}</div>` : ""}

        <div style="margin-top:8px;">${stagesHtml}</div>
      </div>
    `;
  }).join("");

  listEl.innerHTML = codesTableHtml + cardsHtml;
}
