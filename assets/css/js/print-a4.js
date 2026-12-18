import { supabase } from "./config.js";
import { initSession } from "./auth-guard.js";

const ctx = await initSession({ allowedRoles: ["owner", "accounting", "technician"], pageTitle: "طباعة A4" });
const params = new URLSearchParams(window.location.search);
const woId = params.get("id");

if (ctx && woId) renderPrintSheet(woId);

async function renderPrintSheet(id) {
  const sheet = document.getElementById("printSheet");
  const { data: wo } = await supabase.from("work_orders").select("*").eq("id", id).single();
  if (!wo) {
    sheet.innerHTML = "<p>لم يتم العثور على أمر الشغل.</p>";
    return;
  }

  const [{ data: proj }, { data: stages = [] }, { data: assignees = [] }, { data: profiles = [] }] = await Promise.all([
    supabase.from("projects").select("*").eq("id", wo.project_id).single(),
    supabase.from("work_order_stages").select("*").eq("work_order_id", id).order("stage_order"),
    supabase.from("work_order_assignees").select("user_id").eq("work_order_id", id),
    supabase.from("profiles").select("id, full_name"),
  ]);

  const profMap = Object.fromEntries((profiles || []).map((p) => [p.id, p.full_name]));
  const teamNames = (assignees || []).map((a) => profMap[a.user_id]).filter(Boolean);
  const imgs = Array.isArray(wo.screenshot_urls) ? wo.screenshot_urls : [];
  const qtyText = wo.pricing_type === "meter"
    ? `${wo.quantity} × (${wo.length_m || 0} × ${wo.width_m || 0} = ${wo.measured_meters} متر)`
    : `${wo.quantity} قطعة`;

  sheet.innerHTML = `
    <div class="a4-header">
      <div>
        <h1 class="a4-title">شركة لمسة — أمر شغل للتنفيذ</h1>
        <div style="font-size:0.9rem;">نسخة ورشة التنفيذ (بدون أسعار)</div>
      </div>
      <div style="text-align:left;">
        <div>كود المشروع: <strong class="ltr-code">${proj ? proj.code : "-"}</strong></div>
        <div>رقم أمر الشغل: <strong class="ltr-code">${wo.wo_number}</strong></div>
        <div>تاريخ الطباعة: <span class="ltr-code">${new Date().toLocaleDateString("ar-EG")}</span></div>
      </div>
    </div>

    <div class="a4-grid">
      <div><strong>العميل:</strong> ${proj ? proj.client_name : "-"}</div>
      <div><strong>المشروع:</strong> ${proj ? proj.title : "-"}</div>
      <div><strong>البند / المنتج:</strong> ${wo.item_name}</div>
      <div><strong>المقاسات / العدد:</strong> ${qtyText}</div>
      <div><strong>الفريق المكلف:</strong> ${teamNames.length ? teamNames.join("، ") : "-"}</div>
      <div><strong>تاريخ التسليم المطلوب:</strong> <span class="ltr-code">${wo.delivery_date || "-"}</span></div>
    </div>

    <div class="a4-box">
      <div class="a4-box-title">التوصيف الكامل وتفاصيل الشغلانة</div>
      <div style="white-space:pre-line;font-size:0.95rem;">${wo.description || "لا يوجد توصيف إضافي."}</div>
    </div>

    <div class="a4-box">
      <div class="a4-box-title">اسكرين شوت / المخطط المرفق</div>
      ${imgs.length
        ? `<div class="a4-screenshots">${imgs.map((u) => `<img src="${u}" alt="مخطط التنفيذ" />`).join("")}</div>`
        : `<div style="font-size:0.9rem;color:#555;">لا توجد صور مرفقة.</div>`
      }
    </div>

    <div class="a4-box">
      <div class="a4-box-title">مراحل التنفيذ والمتابعة</div>
      <table class="a4-table">
        <thead>
          <tr><th>المرحلة</th><th>الحالة</th><th>المنفّذ</th><th>التوقيت</th></tr>
        </thead>
        <tbody>
          ${stages.map((s) => `
            <tr>
              <td>${s.stage_name}</td>
              <td>${s.status === "completed" ? "تم" : "قيد الانتظار"}</td>
              <td>${s.completed_by ? (profMap[s.completed_by] || "") : ""}</td>
              <td class="ltr-code">${s.completed_at ? new Date(s.completed_at).toLocaleString("ar-EG") : ""}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>

    <div class="a4-signatures">
      <div class="sig-line">توقيع الفني / المنفّذ</div>
      <div class="sig-line">مراجعة الجودة / الفينش</div>
      <div class="sig-line">توقيع الاستلام والتسليم</div>
    </div>
  `;
}
