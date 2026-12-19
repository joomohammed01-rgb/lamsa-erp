import { supabase } from "./config.js";
import { initSession } from "./auth-guard.js";

const ctx = await initSession({
  allowedRoles: ["owner", "accounting", "sales", "production", "technician"],
  pageTitle: "طباعة A4",
});

const params = new URLSearchParams(window.location.search);
const woId = params.get("id");

if (ctx && woId) {
  await renderPrintSheet(woId);
}
bindCopyButton();

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function safeSelect(queryPromise) {
  try {
    const { data, error } = await queryPromise;
    if (error) return [];
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

async function renderPrintSheet(id) {
  const sheet = document.getElementById("printSheet");
  if (!sheet) return;

  const { data: wo, error: woErr } = await supabase
    .from("work_orders")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (woErr || !wo) {
    sheet.innerHTML = `<p style="text-align:center;padding:24px;">لم يتم العثور على أمر الشغل.</p>`;
    return;
  }

  const [projRes, stages, assignees, profiles] = await Promise.all([
    wo.project_id
      ? supabase.from("projects").select("*").eq("id", wo.project_id).maybeSingle()
      : Promise.resolve({ data: null }),
    safeSelect(
      supabase
        .from("work_order_stages")
        .select("*")
        .eq("work_order_id", id)
        .order("stage_order")
    ),
    safeSelect(
      supabase
        .from("work_order_assignees")
        .select("user_id")
        .eq("work_order_id", id)
    ),
    safeSelect(supabase.from("profiles").select("id, full_name")),
  ]);

  const proj = projRes?.data || null;
  const profMap = Object.fromEntries(profiles.map((p) => [p.id, p.full_name]));
  const teamNames = assignees.map((a) => profMap[a.user_id]).filter(Boolean);
  const imgs = Array.isArray(wo.screenshot_urls) ? wo.screenshot_urls : [];

  const qty = wo.qty ?? wo.quantity ?? 1;
  const lengthVal = wo.length_cm ? `${wo.length_cm} سم` : (wo.length_m ? `${wo.length_m} م` : "");
  const widthVal = wo.width_cm ? `${wo.width_cm} سم` : (wo.width_m ? `${wo.width_m} م` : "");
  const dimsText = lengthVal && widthVal ? `${lengthVal} × ${widthVal}` : (wo.measured_meters ? `${wo.measured_meters} متر` : "");

  const qtyText =
    wo.pricing_type === "meter" && dimsText
      ? `${qty} × (${dimsText})`
      : `${qty} قطعة${dimsText ? ` (${dimsText})` : ""}`;

  const autoCode = wo.code || "-";
  const maquetteNum = wo.wo_number || wo.order_number || "-";
  const notesText = wo.notes || wo.description || "لا يوجد توصيف إضافي.";

  const stagesRows = stages.length
    ? stages
        .map(
          (s) => `
            <tr>
              <td>${escapeHtml(s.stage_name || "-")}</td>
              <td>${s.status === "completed" ? "تم" : "قيد الانتظار"}</td>
              <td>${escapeHtml(s.completed_by ? profMap[s.completed_by] || "" : "")}</td>
              <td class="ltr-code">${s.completed_at ? new Date(s.completed_at).toLocaleString("ar-EG") : ""}</td>
            </tr>
          `
        )
        .join("")
    : `<tr><td colspan="4" style="text-align:center;color:#666;">لا توجد مراحل تنفيذ مسجلة.</td></tr>`;

  sheet.innerHTML = `
    <div class="a4-header">
      <div>
        <h1 class="a4-title">شركة لمسة — أمر شغل للتنفيذ</h1>
        <div style="font-size:0.9rem;">نسخة ورشة التنفيذ (بدون أسعار)</div>
      </div>
      <div style="text-align:left;">
        <div>كود المشروع: <strong class="ltr-code">${escapeHtml(proj?.code || "-")}</strong></div>
        <div>كود أمر الشغل: <strong class="ltr-code">${escapeHtml(autoCode)}</strong></div>
        <div>الماكت: <strong class="ltr-code">${escapeHtml(maquetteNum)}</strong></div>
        <div>تاريخ الطباعة: <span class="ltr-code">${new Date().toLocaleDateString("ar-EG")}</span></div>
      </div>
    </div>

    <div class="a4-grid">
      <div><strong>العميل:</strong> ${escapeHtml(proj?.client_name || "-")}</div>
      <div><strong>المشروع:</strong> ${escapeHtml(proj?.title || proj?.name || "-")}</div>
      <div><strong>البند / المنتج:</strong> ${escapeHtml(wo.item_name || "-")}</div>
      <div><strong>المقاسات / العدد:</strong> ${escapeHtml(qtyText)}</div>
      <div><strong>الفريق المكلف:</strong> ${escapeHtml(teamNames.length ? teamNames.join("، ") : "-")}</div>
      <div><strong>تاريخ التسليم المطلوب:</strong> <span class="ltr-code">${escapeHtml(wo.delivery_date ? String(wo.delivery_date).slice(0, 10) : "-")}</span></div>
    </div>

    <div class="a4-box">
      <div class="a4-box-title">التوصيف الكامل وتفاصيل الشغلانة</div>
      <div style="white-space:pre-line;font-size:0.95rem;">${escapeHtml(notesText)}</div>
    </div>

    <div class="a4-box">
      <div class="a4-box-title">اسكرين شوت / المخطط المرفق</div>
      ${
        imgs.length
          ? `<div class="a4-screenshots">${imgs.map((u) => `<img src="${escapeHtml(u)}" alt="مخطط التنفيذ" crossorigin="anonymous" />`).join("")}</div>`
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
          ${stagesRows}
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

function bindCopyButton() {
  const btn = document.getElementById("copySheetImgBtn");
  if (!btn) return;
  btn.addEventListener("click", copyPrintSheetAsImage);
}

async function copyPrintSheetAsImage() {
  const btn = document.getElementById("copySheetImgBtn");
  const target = document.getElementById("printSheet");
  if (!target) return;

  if (typeof window.html2canvas !== "function") {
    alert("مكتبة تحويل الصورة غير محمّلة؛ تأكد من إضافتها في work-order-print.html.");
    return;
  }

  const originalText = btn?.textContent || "📋 نسخ صورة الورقة";
  if (btn) {
    btn.disabled = true;
    btn.textContent = "جاري النسخ...";
  }

  try {
    const canvas = await window.html2canvas(target, {
      scale: 2,
      useCORS: true,
      backgroundColor: "#ffffff",
      logging: false,
      ignoreElements: (el) => el.classList?.contains("no-print"),
    });

    const blob = await new Promise((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/png")
    );
    if (!blob) throw new Error("فشل تجهيز الصورة.");

    if (navigator.clipboard && typeof ClipboardItem !== "undefined") {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      if (btn) btn.textContent = "تم النسخ ✓";
    } else {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `work-order-${woId || Date.now()}.png`;
      a.click();
      URL.revokeObjectURL(url);
      if (btn) btn.textContent = "تم التنزيل كصورة";
    }
  } catch (err) {
    console.error("copyPrintSheetAsImage error:", err);
    alert("تعذر نسخ الصورة تلقائياً؛ جرّب من متصفح يدعم الحافظة أو استخدم الطباعة.");
  } finally {
    setTimeout(() => {
      if (btn) {
        btn.disabled = false;
        btn.textContent = originalText;
      }
    }, 1800);
  }
}
