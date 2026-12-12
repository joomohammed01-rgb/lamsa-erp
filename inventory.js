import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";
import { formatMoney, formatNum } from "./formatters.js";

const ctx = await initSession({
  allowedRoles: ["owner", "accounting", "warehouse", "technician"],
  pageTitle: "المخزن",
});

let items = [], wos = [];

if (ctx) {
  if (ctx.profile.role === "technician") {
    document.getElementById("invAddItemPanel").style.display = "none";
  }
  bindInv();
  await loadInv();
}

function showMsg(txt, err = false) {
  const el = document.getElementById("invMsg");
  el.textContent = txt;
  el.className = `alert-box ${err ? "alert-error" : "alert-ok"}`;
  el.style.display = "block";
}

function bindInv() {
  document.getElementById("addInvItemForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const row = {
      name: document.getElementById("invName").value.trim(),
      unit: document.getElementById("invUnit").value.trim(),
      stock_qty: Number(document.getElementById("invQty").value),
      min_stock_qty: Number(document.getElementById("invMin").value),
      avg_unit_cost: Number(document.getElementById("invCost").value),
    };
    const { data, error } = await supabase.from("inventory_items").insert(row).select().single();
    if (error) return showMsg(error.message, true);
    await logAudit(ctx.profile, "إضافة خامة للمخزن", "inventory_items", data.id, row);
    e.target.reset();
    showMsg("تم إضافة الصنف للمخزن.");
    await loadInv();
  });

  document.getElementById("issueMatForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const itemId = document.getElementById("issueItemId").value;
    const qty = Number(document.getElementById("issueQty").value);
    const woId = document.getElementById("issueWoId").value;
    const notes = document.getElementById("issueNotes").value.trim();

    const item = items.find((x) => x.id === itemId);
    const wo = wos.find((x) => x.id === woId);
    if (!item || !wo) return;

    if (Number(item.stock_qty) < qty) {
      return showMsg(`الرصيد المتاح (${item.stock_qty}) أقل من الكمية المطلوبة (${qty})`, true);
    }

    const totalCost = Number((qty * Number(item.avg_unit_cost || 0)).toFixed(2));
    await supabase.from("inventory_movements").insert({
      item_id: itemId,
      movement_type: "out",
      qty,
      unit_cost: item.avg_unit_cost,
      total_cost: totalCost,
      work_order_id: woId,
      project_id: wo.project_id,
      notes,
      created_by: ctx.profile.id,
    });

    await supabase.from("inventory_items").update({
      stock_qty: Number(item.stock_qty) - qty,
      updated_at: new Date().toISOString(),
    }).eq("id", itemId);

    await logAudit(ctx.profile, "صرف خامة على أمر شغل", "inventory_movements", woId, {
      item: item.name,
      qty,
      totalCost,
      wo_number: wo.wo_number,
    });

    e.target.reset();
    showMsg("تم صرف الخامة وتحديث رصيد المخزن.");
    await loadInv();
  });
}

async function loadInv() {
  const [{ data: inv }, { data: orders }] = await Promise.all([
    supabase.from("inventory_items").select("*").order("name"),
    supabase.from("work_orders").select("id, wo_number, item_name, project_id").order("created_at", { ascending: false }),
  ]);
  items = inv || [];
  wos = orders || [];

  document.getElementById("issueItemId").innerHTML = items.map((i) => `<option value="${i.id}">${i.name} (متاح: ${i.stock_qty})</option>`).join("");
  document.getElementById("issueWoId").innerHTML = wos.map((w) => `<option value="${w.id}" class="ltr-code">${w.wo_number} — ${w.item_name}</option>`).join("");

  document.getElementById("invBody").innerHTML = items.map((i) => {
    const isLow = Number(i.stock_qty) <= Number(i.min_stock_qty);
    return `
      <tr>
        <td style="font-weight:700;">${i.name}</td>
        <td>${formatNum(i.stock_qty)} ${i.unit}</td>
        <td>${formatNum(i.min_stock_qty)}</td>
        <td>${formatMoney(i.avg_unit_cost)}</td>
        <td><span class="badge ${isLow ? "badge-danger" : "badge-success"}">${isLow ? "قارب على النفاذ" : "متوفر"}</span></td>
      </tr>
    `;
  }).join("") || `<tr><td colspan="5" style="color:var(--muted);">المخزن فارغ.</td></tr>`;
}
