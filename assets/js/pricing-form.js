import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";

const ctx = await initSession({
  allowedRoles: ["owner", "accounting"],
  pageTitle: "إضافة / تعديل مشروع",
});

const editId = new URLSearchParams(window.location.search).get("id") || "";

if (ctx) {
  if (editId) await loadProject();
  document.getElementById("projectForm")?.addEventListener("submit", saveProject);
}

function showMsg(text, isErr = false) {
  const el = document.getElementById("projFormMsg");
  if (!el) return;
  el.textContent = text;
  el.className = `alert-box ${isErr ? "alert-error" : "alert-ok"}`;
  el.style.display = "block";
}

async function loadProject() {
  const { data, error } = await supabase
    .from("projects")
    .select("*")
    .eq("id", editId)
    .single();

  if (error || !data) {
    showMsg(error?.message || "تعذر تحميل بيانات المشروع.", true);
    return;
  }

  const titleEl = document.getElementById("projFormTitle");
  if (titleEl) titleEl.textContent = `تعديل مشروع: ${data.title || ""}`;

  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.value = v ?? "";
  };

  setVal("projCode", data.code);
  setVal("projTitle", data.title);
  setVal("projClientName", data.client_name);
  setVal("projStatus", data.status || "active");
  setVal("projNotes", data.notes);
}

async function saveProject(e) {
  e.preventDefault();
  const btn = document.getElementById("saveProjBtn");
  if (btn) btn.disabled = true;

  try {
    const code = document.getElementById("projCode")?.value.trim() || "";
    const title = document.getElementById("projTitle")?.value.trim() || "";
    const clientName = document.getElementById("projClientName")?.value.trim() || "";
    const status = document.getElementById("projStatus")?.value || "active";
    const notes = document.getElementById("projNotes")?.value.trim() || "";

    if (!title || !clientName) {
      throw new Error("برجاء إدخال اسم المشروع واسم العميل.");
    }

    const payload = {
      code: code || null,
      title,
      client_name: clientName,
      status,
      notes: notes || null,
      updated_at: new Date().toISOString(),
    };

    if (editId) {
      const { error } = await supabase.from("projects").update(payload).eq("id", editId);
      if (error) throw error;
      await logAudit(ctx.profile, "تعديل مشروع", "projects", editId, { title, client_name: clientName });
    } else {
      payload.created_by = ctx.profile.id;
      const { data, error } = await supabase.from("projects").insert(payload).select().single();
      if (error) throw error;
      await logAudit(ctx.profile, "إضافة مشروع", "projects", data.id, { title, client_name: clientName });
    }

    window.location.href = "./projects.html";
  } catch (err) {
    showMsg(err.message || "حدث خطأ أثناء حفظ المشروع", true);
    if (btn) btn.disabled = false;
  }
}
