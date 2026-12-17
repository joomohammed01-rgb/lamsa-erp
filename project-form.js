import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";

const editId = new URLSearchParams(window.location.search).get("id") || "";
const isEditMode = Boolean(editId);

const ctx = await initSession({
  allowedRoles: ["owner", "accounting"],
  pageTitle: isEditMode ? "تعديل مشروع" : "إضافة مشروع",
});

let clientsList = [], existingCodes = [], currentProject = null;

if (ctx) {
  await loadFormData();
  document.getElementById("projectForm")?.addEventListener("submit", saveProject);
}

function showMsg(text, isErr = false) {
  const el = document.getElementById("projFormMsg");
  if (!el) return;
  el.textContent = text;
  el.className = `alert-box ${isErr ? "alert-error" : "alert-ok"}`;
  el.style.display = "block";
}

function generateNextProjectCode() {
  let maxNum = 0;
  for (const c of existingCodes) {
    const m = String(c || "").trim().match(/(\d+)$/);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `PRJ-${String(maxNum + 1).padStart(3, "0")}`;
}

async function loadFormData() {
  const [{ data: cl, error: clErr }, { data: pr, error: prErr }] = await Promise.all([
    supabase.from("clients").select("id, name, company_name, client_type").order("name", { ascending: true }),
    supabase.from("projects").select("code"),
  ]);

  if (clErr) showMsg(clErr.message, true);
  if (!prErr) existingCodes = (pr || []).map((x) => x.code);
  clientsList = cl || [];

  if (isEditMode) {
    const { data: proj, error: projErr } = await supabase
      .from("projects")
      .select("*")
      .eq("id", editId)
      .single();

    if (projErr || !proj) {
      showMsg(projErr?.message || "تعذر العثور على بيانات المشروع.", true);
      return;
    }

    currentProject = proj;
    document.title = `تعديل مشروع: ${proj.title || ""} — نظام شركة لمسة`;
    const headingEl = document.getElementById("projFormTitle") || document.querySelector(".panel-title");
    if (headingEl) headingEl.textContent = `تعديل مشروع: ${proj.title || ""}`;

    const saveBtn = document.getElementById("saveProjBtn");
    if (saveBtn) saveBtn.textContent = "حفظ التعديلات";

    document.getElementById("projTitle").value = proj.title || "";
    document.getElementById("projNotes").value = proj.notes || "";
  }

  const selectEl = document.getElementById("projClientSelect");
  if (selectEl) {
    if (!clientsList.length) {
      selectEl.innerHTML = `<option value="">-- لا يوجد عملاء مسجلون بعد --</option>`;
    } else {
      selectEl.innerHTML =
        `<option value="">-- اختر العميل --</option>` +
        clientsList
          .map(
            (c) =>
              `<option value="${c.id}" data-name="${c.name || ""}">${c.name}${c.company_name ? ` — ${c.company_name}` : ""}</option>`
          )
          .join("");
    }

    if (currentProject?.client_id) {
      selectEl.value = currentProject.client_id;
    }
  }
}

async function saveProject(e) {
  e.preventDefault();
  const btn = document.getElementById("saveProjBtn");
  btn.disabled = true;

  try {
    const title = document.getElementById("projTitle").value.trim();
    const clientId = document.getElementById("projClientSelect").value;
    const notes = document.getElementById("projNotes").value.trim();

    if (!title) throw new Error("اسم المشروع مطلوب.");
    const selectedClient = clientsList.find((c) => c.id === clientId);
    if (!selectedClient) throw new Error("برجاء اختيار العميل.");

    if (isEditMode) {
      const payload = {
        title,
        client_id: selectedClient.id,
        client_name: selectedClient.name,
        notes: notes || null,
        updated_at: new Date().toISOString(),
      };

      const { error } = await supabase.from("projects").update(payload).eq("id", editId);
      if (error) throw error;

      await logAudit(ctx.profile, "تعديل مشروع", "projects", editId, {
        title,
        client_name: selectedClient.name,
      });
    } else {
      const autoCode = generateNextProjectCode();
      const payload = {
        code: autoCode,
        title,
        client_id: selectedClient.id,
        client_name: selectedClient.name,
        notes: notes || null,
        status: "active",
        created_by: ctx.profile.id,
      };

      const { data, error } = await supabase.from("projects").insert(payload).select().single();
      if (error) throw error;

      await logAudit(ctx.profile, "إضافة مشروع", "projects", data.id, {
        code: autoCode,
        title,
        client_name: selectedClient.name,
      });
    }

    window.location.href = "./projects.html";
  } catch (err) {
    showMsg(err.message || "حدث خطأ أثناء حفظ المشروع", true);
    btn.disabled = false;
  }
}
