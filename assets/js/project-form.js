import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";

const ctx = await initSession({
  allowedRoles: ["owner", "accounting"],
  pageTitle: "إضافة / تعديل مشروع",
});

const editId = new URLSearchParams(window.location.search).get("id") || "";
let clientsCache = [];

if (ctx) {
  await loadClients();
  if (editId) await loadProject();
  document.getElementById("projectForm")?.addEventListener("submit", saveProject);
}

function showMsg(text, isErr = false) {
  const el = document.getElementById("projectFormMsg") || document.getElementById("projFormMsg");
  if (!el) return;
  el.textContent = text;
  el.className = `alert-box ${isErr ? "alert-error" : "alert-ok"}`;
  el.style.display = "block";
}

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function loadClients() {
  const selectEl = document.getElementById("projClientId");
  if (!selectEl) return;

  selectEl.innerHTML = `<option value="">جاري تحميل العملاء...</option>`;

  let res = await supabase
    .from("clients")
    .select("*")
    .order("created_at", { ascending: false });

  if (res.error) {
    res = await supabase.from("clients").select("*");
  }

  if (res.error) {
    selectEl.innerHTML = `<option value="">تعذر تحميل العملاء</option>`;
    showMsg("تعذر تحميل قائمة العملاء: " + res.error.message, true);
    return;
  }

  clientsCache = res.data || [];

  if (clientsCache.length === 0) {
    selectEl.innerHTML = `<option value="">لا يوجد عملاء مسجلون بعد</option>`;
    return;
  }

  const options = clientsCache.map((c) => {
    const label = [
      c.name || c.full_name || c.client_name || "عميل بدون اسم",
      c.company_name ? `(${c.company_name})` : "",
      c.phone ? `- ${c.phone}` : "",
    ]
      .filter(Boolean)
      .join(" ");
    return `<option value="${escapeHtml(c.id)}">${escapeHtml(label)}</option>`;
  });

  selectEl.innerHTML = `<option value="">اختر العميل...</option>${options.join("")}`;
}

async function loadProject() {
  const { data, error } = await supabase
    .from("projects")
    .select("*")
    .eq("id", editId)
    .maybeSingle();

  if (error || !data) {
    showMsg(error?.message || "تعذر تحميل بيانات المشروع.", true);
    return;
  }

  const titleEl = document.getElementById("projectFormTitle") || document.getElementById("projFormTitle");
  if (titleEl) {
    titleEl.textContent = `تعديل مشروع: ${data.name || data.title || ""}`;
  }

  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el && v !== undefined && v !== null) el.value = v;
  };

  setVal("editingProjectId", data.id);
  setVal("projName", data.name || data.title || "");
  setVal("projStatus", data.status || "active");
  setVal("projStartDate", (data.start_date || "").slice(0, 10));
  setVal("projDueDate", (data.due_date || data.expected_delivery_date || "").slice(0, 10));
  setVal("projNotes", data.notes || "");

  const selectEl = document.getElementById("projClientId");
  if (selectEl) {
    if (data.client_id && [...selectEl.options].some((o) => o.value === String(data.client_id))) {
      selectEl.value = String(data.client_id);
    } else if (data.client_name) {
      const matched = clientsCache.find(
        (c) => String(c.name || "").trim() === String(data.client_name).trim()
      );
      if (matched) selectEl.value = String(matched.id);
    }
  }
}

async function saveProject(e) {
  e.preventDefault();
  const btn = document.getElementById("saveProjectBtn") || document.getElementById("saveProjBtn");
  if (btn) btn.disabled = true;

  try {
    const name = document.getElementById("projName")?.value.trim() || "";
    const clientId = document.getElementById("projClientId")?.value || "";
    const status = document.getElementById("projStatus")?.value || "active";
    const startDate = document.getElementById("projStartDate")?.value || null;
    const dueDate = document.getElementById("projDueDate")?.value || null;
    const notes = document.getElementById("projNotes")?.value.trim() || null;

    if (!name || !clientId) {
      throw new Error("برجاء إدخال اسم المشروع واختيار العميل.");
    }

    const selectedClient = clientsCache.find((c) => String(c.id) === String(clientId));
    const clientName = selectedClient?.name || null;

    const basePayload = {
      name,
      title: name,
      client_id: clientId,
      client_name: clientName,
      status,
      start_date: startDate,
      due_date: dueDate,
      notes,
      updated_at: new Date().toISOString(),
    };

    const tryWrite = async (payload) => {
      if (editId) {
        return await supabase.from("projects").update(payload).eq("id", editId).select().maybeSingle();
      }
      return await supabase
        .from("projects")
        .insert({ ...payload, created_by: ctx.profile.id })
        .select()
        .single();
    };

    let { data, error } = await tryWrite(basePayload);

    // لو الجدول لا يحتوي على أحد الأعمدة الاختيارية (مثل title أو start_date أو due_date)
    if (error && /column .* does not exist|schema cache/i.test(error.message || "")) {
      const minimalPayload = {
        name,
        client_id: clientId,
        status,
        notes,
      };
      ({ data, error } = await tryWrite(minimalPayload));
    }

    if (error) throw error;

    await logAudit(
      ctx.profile,
      editId ? "تعديل مشروع" : "إضافة مشروع",
      "projects",
      data?.id || editId,
      { name, client_id: clientId, client_name: clientName }
    );

    window.location.href = "./projects.html";
  } catch (err) {
    showMsg(err?.message || "حدث خطأ أثناء حفظ المشروع", true);
    if (btn) btn.disabled = false;
  }
}
