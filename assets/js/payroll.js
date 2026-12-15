import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";
import { formatMoney } from "./formatters.js";

function safeTodayISO() {
  try {
    return new Date().toISOString().slice(0, 10);
  } catch (_) {
    return "";
  }
}

const ctx = await initSession({ allowedRoles: ["owner", "accounting"], pageTitle: "المرتبات الأسبوعية" });
let weeks = [], employees = [], entries = [];

if (ctx) {
  const todayStr = safeTodayISO();
  const startEl = document.getElementById("wkStart");
  const endEl = document.getElementById("wkEnd");
  if (startEl && todayStr) startEl.value = todayStr;
  if (endEl && todayStr) endEl.value = todayStr;

  document.getElementById("newWeekForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const row = {
      week_label: document.getElementById("wkLabel").value.trim(),
      start_date: document.getElementById("wkStart").value,
      end_date: document.getElementById("wkEnd").value,
    };
    const { data, error } = await supabase.from("payroll_weeks").insert(row).select().single();
    if (!error && data) {
      await logAudit(ctx.profile, "فتح أسبوع مرتبات", "payroll_weeks", data.id, row);
      e.target.reset();
      if (startEl && todayStr) startEl.value = todayStr;
      if (endEl && todayStr) endEl.value = todayStr;
      await loadPayroll(data.id);
    }
  });

  document.getElementById("weekSelect")?.addEventListener("change", renderSelectedWeek);
  document.getElementById("closeWeekBtn")?.addEventListener("click", closeCurrentWeek);
  await loadPayroll();
}

async function loadPayroll(selectId = null) {
  try {
    const [{ data: w }, { data: emp }, { data: ent }] = await Promise.all([
      supabase.from("payroll_weeks").select("*").order("created_at", { ascending: false }),
      supabase.from("profiles").select("id, full_name, phone").eq("is_active", true).order("full_name"),
      supabase.from("payroll_entries").select("*"),
    ]);
    weeks = Array.isArray(w) ? w : [];
    employees = Array.isArray(emp) ? emp : [];
    entries = Array.isArray(ent) ? ent : [];
  } catch (_) {
    weeks = [];
    employees = [];
    entries = [];
  }

  const sel = document.getElementById("weekSelect");
  if (sel) {
    sel.innerHTML = weeks
      .map((wk) => `<option value="${wk.id}">${wk.week_label} (${wk.start_date} → ${wk.end_date})</option>`)
      .join("");
    if (selectId) sel.value = selectId;
  }
  renderSelectedWeek();
}

function renderSelectedWeek() {
  const weekId = document.getElementById("weekSelect")?.value;
  const wk = weeks.find((x) => x.id === weekId);
  const badge = document.getElementById("weekStatusBadge");
  const closeBtn = document.getElementById("closeWeekBtn");
  const bodyEl = document.getElementById("payrollBody");

  if (!wk) {
    if (badge) badge.textContent = "لا يوجد أسبوع";
    if (bodyEl) bodyEl.innerHTML = "";
    if (closeBtn) closeBtn.disabled = true;
    return;
  }

  if (badge) {
    badge.textContent = wk.is_closed ? "مقفل (Read-only)" : "مفتوح";
    badge.className = `badge ${wk.is_closed ? "badge-danger" : "badge-success"}`;
  }
  if (closeBtn) {
    closeBtn.disabled = Boolean(wk.is_closed) || ctx?.profile?.role !== "owner";
  }

  if (bodyEl) {
    bodyEl.innerHTML = employees.map((emp) => {
      const existing = entries.find((e) => e.payroll_week_id === wk.id && e.employee_id === emp.id) || {};
      const base = Number(existing.base_salary || 0);
      const bonus = Number(existing.bonus || 0);
      const advTaken = Number(existing.advances_taken || 0);
      const carriedIn = Number(existing.carried_advance_in || 0);
      const ded = Number(existing.deductions || 0);
      const diff = (base + bonus) - (advTaken + carriedIn + ded);
      const netOut = diff > 0 ? diff : 0;
      const carriedOut = diff < 0 ? Math.abs(diff) : 0;

      return `
        <tr data-emp="${emp.id}">
          <td><strong>${emp.full_name}</strong><div class="ltr-code" style="font-size:0.78rem;color:var(--muted);">${emp.phone || ""}</div></td>
          <td><input type="number" step="0.01" class="p-base" value="${base}" ${wk.is_closed ? "disabled" : ""} /></td>
          <td><input type="number" step="0.01" class="p-bonus" value="${bonus}" ${wk.is_closed ? "disabled" : ""} /></td>
          <td><input type="number" step="0.01" class="p-adv" value="${advTaken}" ${wk.is_closed ? "disabled" : ""} /></td>
          <td><input type="number" step="0.01" class="p-cin" value="${carriedIn}" ${wk.is_closed ? "disabled" : ""} /></td>
          <td><input type="number" step="0.01" class="p-ded" value="${ded}" ${wk.is_closed ? "disabled" : ""} /></td>
          <td style="font-weight:800;color:var(--success);">${formatMoney(netOut)}</td>
          <td style="font-weight:700;color:var(--warning);">${formatMoney(carriedOut)}</td>
          <td>${!wk.is_closed ? `<button class="btn btn-primary btn-sm" onclick="window.__saveEntry('${wk.id}', '${emp.id}', this)">حفظ</button>` : "مقفل"}</td>
        </tr>
      `;
    }).join("");
  }
}

window.__saveEntry = async (weekId, empId, btnEl) => {
  const tr = btnEl.closest("tr");
  const base = Number(tr.querySelector(".p-base").value || 0);
  const bonus = Number(tr.querySelector(".p-bonus").value || 0);
  const adv = Number(tr.querySelector(".p-adv").value || 0);
  const cin = Number(tr.querySelector(".p-cin").value || 0);
  const ded = Number(tr.querySelector(".p-ded").value || 0);
  const diff = (base + bonus) - (adv + cin + ded);
  const netOut = diff > 0 ? Number(diff.toFixed(2)) : 0;
  const carriedOut = diff < 0 ? Number(Math.abs(diff).toFixed(2)) : 0;

  await supabase.from("payroll_entries").upsert({
    payroll_week_id: weekId,
    employee_id: empId,
    base_salary: base,
    bonus,
    advances_taken: adv,
    carried_advance_in: cin,
    deductions: ded,
    net_payout: netOut,
    carried_advance_out: carriedOut,
  }, { onConflict: "payroll_week_id,employee_id" });

  await logAudit(ctx.profile, "حفظ مرتب أسبوعي", "payroll_entries", empId, { weekId, netOut, carriedOut });
  await loadPayroll(weekId);
};

async function closeCurrentWeek() {
  if (ctx.profile.role !== "owner") return;
  const weekId = document.getElementById("weekSelect").value;
  const wk = weeks.find((x) => x.id === weekId);
  if (!wk || wk.is_closed) return;

  const wkEntries = entries.filter((e) => e.payroll_week_id === weekId);
  const totalPayout = wkEntries.reduce((s, e) => s + Number(e.net_payout || 0), 0);

  if (totalPayout > 0) {
    await supabase.from("treasury_transactions").insert({
      direction: "out",
      category: "payroll",
      amount: totalPayout,
      description: `صرف مرتبات الأسبوع: ${wk.week_label}`,
      payroll_week_id: weekId,
      is_locked: true,
      created_by: ctx.profile.id,
    });
  }

  await supabase.from("payroll_weeks").update({
    is_closed: true,
    closed_at: new Date().toISOString(),
    closed_by: ctx.profile.id,
  }).eq("id", weekId);

  await logAudit(ctx.profile, "تقفيل أسبوع مرتبات", "payroll_weeks", weekId, { totalPayout });
  await loadPayroll(weekId);
}
