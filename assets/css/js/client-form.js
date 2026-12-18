import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";

const ctx = await initSession({ allowedRoles: ["owner", "accounting"], pageTitle: "إضافة عميل" });
const editId = new URLSearchParams(window.location.search).get("id") || "";
let existingCodes = [];

if (ctx) {
  await loadFormData();
  document.getElementById("clientForm")?.addEventListener("submit", saveClient);
}

function showMsg(text, isErr = false) {
  const el = document.getElementById("clientFormMsg");
  if (!el) return;
  el.textContent = text;
  el.className = `alert-box ${isErr ? "alert-error" : "alert-ok"}`;
  el.style.display = "block";
}

function generateClientCode() {
  let maxNum = 0;
  for (const c of existingCodes) {
    const m = String(c || "").trim().match(/(\d+)$/);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `CLT-${String(maxNum + 1).padStart(3, "0")}`;
}

async function loadFormData() {
  const { data: allClients, error: codesErr } = await supabase.from("clients").select("code");
  if (!codesErr) {
    existingCodes = (allClients || []).map((x) => x.code);
  }

  if (editId) {
    const { data: c, error } = await supabase.from("clients").select("*").eq("id", editId).single();
    if (error) {
      showMsg(error.message || "تعذر تحميل بيانات العميل", true);
      return;
    }
    if (c) {
      document.getElementById("clientFormTitle").textContent = `تعديل عميل: ${c.name || ""}`;
      document.getElementById("clientName").value = c.name || "";
      document.getElementById("clientPhone").value = c.phone || "";
      document.getElementById("clientAddress").value = c.address || "";
      document.getElementById("clientCompany").value = c.company_name || "";
      document.getElementById("clientType").value = c.client_type || "";
    }
  }
}

async function saveClient(e) {
  e.preventDefault();
  const btn = document.getElementById("saveClientBtn");
  btn.disabled = true;

  try {
    const name = document.getElementById("clientName").value.trim();
    const phone = document.getElementById("clientPhone").value.trim();
    const address = document.getElementById("clientAddress").value.trim();
    const companyName = document.getElementById("clientCompany").value.trim();
    const clientType = document.getElementById("clientType").value;

    if (!name || !phone || !address || !clientType) {
      throw new Error("برجاء استكمال الحقول الإجبارية (اسم العميل، الرقم، العنوان، نوع العميل).");
    }

    if (editId) {
      const payload = {
        name,
        phone,
        address,
        company_name: companyName || null,
        client_type: clientType,
        updated_at: new Date().toISOString(),
      };
      const { error } = await supabase.from("clients").update(payload).eq("id", editId);
      if (error) throw error;
      await logAudit(ctx.profile, "تعديل عميل", "clients", editId, { name, client_type: clientType });
    } else {
      const autoCode = generateClientCode();
      const payload = {
        code: autoCode,
        name,
        phone,
        address,
        company_name: companyName || null,
        client_type: clientType,
        created_by: ctx.profile?.id || null,
      };
      const { data, error } = await supabase.from("clients").insert(payload).select().single();
      if (error) throw error;
      await logAudit(ctx.profile, "إضافة عميل", "clients", data.id, { code: autoCode, name, client_type: clientType });
    }

    window.location.href = "./clients.html";
  } catch (err) {
    showMsg(err.message || "حدث خطأ أثناء حفظ العميل", true);
    btn.disabled = false;
  }
}
