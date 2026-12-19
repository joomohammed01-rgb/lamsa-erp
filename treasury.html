// مثال لربط أزرار التعديل والحذف داخل دالة رسم صفوف الخزنة
function renderTreasuryRow(tx) {
  const isOut = tx.direction === "out" || tx.direction === "expense";
  const amountText = `${isOut ? "-" : ""}${Number(tx.amount || 0).toLocaleString("ar-EG")} ج.م`;
  const dateText = tx.created_at
    ? new Date(tx.created_at).toLocaleDateString("ar-EG")
    : "";

  return `
    <tr data-id="${tx.id}">
      <td>${dateText}</td>
      <td><span class="badge ${isOut ? "badge-danger" : "badge-success"}">${tx.category || tx.direction || ""}</span></td>
      <td>${tx.description || ""}</td>
      <td class="${isOut ? "text-danger" : "text-success"}">${amountText}</td>
      <td style="display:flex;gap:6px;flex-wrap:wrap;">
        <a class="btn btn-ghost btn-sm" href="treasury-form.html?id=${encodeURIComponent(tx.id)}">تعديل</a>
        <button type="button" class="btn btn-danger btn-sm del-tx-btn" data-id="${tx.id}">حذف</button>
      </td>
    </tr>
  `;
}

// تفويض حدث الحذف على tbody
tbodyEl.addEventListener("click", async (e) => {
  const btn = e.target.closest(".del-tx-btn");
  if (!btn) return;

  const id = btn.dataset.id;
  if (!id) return;

  const ok = confirm("هل أنت متأكد من حذف هذه الحركة المالية؟ سيتم تحديث رصيد الخزنة.");
  if (!ok) return;

  btn.disabled = true;
  const { error } = await supabase
    .from("treasury_transactions")
    .delete()
    .eq("id", id);

  if (error) {
    alert("تعذر حذف الحركة: " + error.message);
    btn.disabled = false;
    return;
  }

  await loadTreasury(); // إعادة حساب الإجماليات وتحديث الجدول
});
