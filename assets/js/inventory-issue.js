import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";

const ctx = await initSession({ allowedRoles: ["owner", "accounting", "technician"], pageTitle: "صرف صنف" });
const preselectedItemId = new URLSearchParams(window.location.search).get("item_id") || "";
let items = [];

if (ctx) {
  await loadIssueOptions();
  document.getElementById("invIssueForm")?.addEventListener("submit", submitIssue);
}

function showMsg(text, isErr = false) {
  const el = document.getElementById("invIssueMsg");
  if (!el) return;
  el.textContent = text;
  el.className = `alert-box ${isErr ? "alert-error" : "alert-ok"}`;
  el.style.display = "block";
}

async function loadIssueOptions() {
  const [{ data: inv }, { data: wos }] = await Promise.all([
    supabase.from("inventory_items").select("id, name, unit, quantity").order("name", { ascending: true }),
    supabase.from("work_orders").select("id, wo_number, item_name").order("created_at", { ascending: false }),
  ]);

  items = inv || [];
  const itemSelect = document.getElementById("issueItemId");
  if (itemSelect) {
    itemSelect.innerHTML =
      `<option value="">-- اختر الخامة --</option>` +
      items.map((i) => `<option value="${i.id}">${i.name} (الرصيد: ${i.quantity} ${i.unit || ""})</option>`).join("");
    if (preselectedItemId) itemSelect.value = preselectedItemId;
  }

  const woSelect = document.getElementById("issueWorkOrderId");
  if (woSelect) {
    woSelect.innerHTML =
      `<option value="">-- بدون أمر شغل محدد --</option>` +
      (wos || []).map((w) => `<option value="${w.id}">${w.wo_number} — ${w.item_name}</option>`).join("");
  }
}

async function submitIssue(e) {
  e.preventDefault();
  const btn = document.getElementById("confirmIssueBtn");
  btn.disabled = true;

  try {
    const itemId = document.getElementById("issueItemId").value;
    const issueQty = Number(document.getElementById("issueQty").value || 0);
    const woId = document.getElementById("issueWorkOrderId").value || null;
    const notes = document.getElementById("issueNotes").value.trim();

    const item = items.find((x) => x.id === itemId);
    if (!item) throw new Error("برجاء اختيار الخامة.");
    if (!issueQty || issueQty <= 0) throw new Error("برجاء إدخال كمية منصرفة صحيحة.");

    const currentQty = Number(item.quantity || 0);
    if (issueQty > currentQty) {
      throw new Error(`الكمية المطلوبة (${issueQty}) أكبر من الرصيد المتاح (${currentQty}).`);
    }

    const newQty = currentQty - issueQty;
    const { error: updErr } = await supabase
      .from("inventory_items")
      .update({ quantity: newQty, updated_at: new Date().toISOString() })
      .eq("id", item.id);
    if (updErr) throw updErr;

    const { error: txErr } = await supabase.from("inventory_transactions").insert({
      item_id: item.id,
      work_order_id: woId,
      tx_type: "issue",
      quantity: issueQty,
      notes: notes || null,
      created_by: ctx.profile.id,
    });
    if (txErr) {
      console.warn("inventory_transactions insert warning:", txErr.message);
    }

    await logAudit(ctx.profile, "صرف صنف من المخزن", "inventory_items", item.id, {
      name: item.name,
      issued_qty: issueQty,
      remaining_qty: newQty,
      work_order_id: woId,
    });

    window.location.href = "./inventory.html";
  } catch (err) {
    showMsg(err.message || "حدث خطأ أثناء صرف الصنف", true);
    btn.disabled = false;
  }
}
