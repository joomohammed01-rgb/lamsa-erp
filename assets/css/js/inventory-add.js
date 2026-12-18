import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";

const ctx = await initSession({ allowedRoles: ["owner", "accounting"], pageTitle: "إضافة صنف" });
const editId = new URLSearchParams(window.location.search).get("id") || "";

if (ctx) {
  if (editId) await loadExisting();
  document.getElementById("invAddForm")?.addEventListener("submit", saveItem);
}

function showMsg(text, isErr = false) {
  const el = document.getElementById("invAddMsg");
  if (!el) return;
  el.textContent = text;
  el.className = `alert-box ${isErr ? "alert-error" : "alert-ok"}`;
  el.style.display = "block";
}

async function loadExisting() {
  const { data } = await supabase.from("inventory_items").select("*").eq("id", editId).single();
  if (data) {
    document.getElementById("invAddTitle").textContent = `تعديل صنف: ${data.name || ""}`;
    document.getElementById("invName").value = data.name || "";
    document.getElementById("invUnit").value = data.unit || "";
    document.getElementById("invQty").value = data.quantity ?? 0;
    document.getElementById("invMinQty").value = data.min_quantity ?? 0;
    document.getElementById("invCost").value = data.unit_cost ?? 0;
  }
}

async function saveItem(e) {
  e.preventDefault();
  const btn = document.getElementById("saveInvBtn");
  btn.disabled = true;

  try {
    const name = document.getElementById("invName").value.trim();
    const unit = document.getElementById("invUnit").value.trim();
    const quantity = Number(document.getElementById("invQty").value || 0);
    const minQuantity = Number(document.getElementById("invMinQty").value || 0);
    const unitCost = Number(document.getElementById("invCost").value || 0);

    if (!name || !unit) throw new Error("برجاء إدخال اسم الخامة والوحدة.");

    const payload = {
      name,
      unit,
      quantity,
      min_quantity: minQuantity,
      unit_cost: unitCost,
      updated_at: new Date().toISOString(),
    };

    if (editId) {
      const { error } = await supabase.from("inventory_items").update(payload).eq("id", editId);
      if (error) throw error;
      await logAudit(ctx.profile, "تعديل صنف مخزن", "inventory_items", editId, { name, quantity });
    } else {
      payload.created_by = ctx.profile.id;
      const { data, error } = await supabase.from("inventory_items").insert(payload).select().single();
      if (error) throw error;
      await logAudit(ctx.profile, "إضافة صنف مخزن", "inventory_items", data.id, { name, quantity });
    }

    window.location.href = "./inventory.html";
  } catch (err) {
    showMsg(err.message || "حدث خطأ أثناء الحفظ", true);
    btn.disabled = false;
  }
}
