import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";
import { formatMoney } from "./formatters.js";

const ctx = await initSession({ allowedRoles: ["owner", "accounting"], pageTitle: "كتالوج التسعير" });
if (ctx) {
  document.getElementById("pricingForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const row = {
      name: document.getElementById("prName").value.trim(),
      pricing_type: document.getElementById("prType").value,
      unit_price: Number(document.getElementById("prPrice").value),
      notes: document.getElementById("prNotes").value.trim(),
    };
    const { data, error } = await supabase.from("pricing_items").insert(row).select().single();
    if (!error && data) {
      await logAudit(ctx.profile, "إضافة بند تسعير", "pricing_items", data.id, row);
      e.target.reset();
      await loadPricing();
    }
  });
  await loadPricing();
}

async function loadPricing() {
  const { data: items = [] } = await supabase.from("pricing_items").select("*").order("created_at", { ascending: false });
  document.getElementById("pricingBody").innerHTML = items.map((it) => `
    <tr>
      <td style="font-weight:700;">${it.name}</td>
      <td><span class="badge badge-info">${it.pricing_type === "meter" ? "بالمتر" : "بالقطعة"}</span></td>
      <td>${formatMoney(it.unit_price)}</td>
      <td>${it.notes || "-"}</td>
      <td><button class="btn btn-ghost btn-sm" onclick="window.__editPrice('${it.id}', ${it.unit_price})">تعديل السعر</button></td>
    </tr>
  `).join("") || `<tr><td colspan="5" style="color:var(--muted);">لا توجد بنود.</td></tr>`;
}

window.__editPrice = async (id, oldPrice) => {
  const next = prompt("أدخل السعر الجديد:", oldPrice);
  if (next === null || isNaN(Number(next))) return;
  await supabase.from("pricing_items").update({ unit_price: Number(next) }).eq("id", id);
  await logAudit(ctx.profile, "تعديل سعر بند", "pricing_items", id, { oldPrice, newPrice: Number(next) });
  await loadPricing();
};
