// دوال التنسيق وحسابات التسعير ومراحل التنفيذ لنظام لمسة

export function formatMoney(val) {
  const num = Number(val || 0);
  return num.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }) + " ج.م";
}

export function formatNum(val, decimals = 2) {
  const num = Number(val || 0);
  return num.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  });
}

export function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function toCm(val) {
  const n = Number(val || 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  // إذا أدخل المستخدم القيمة بالمتر (مثل 1 أو 1.5 أو 2) نحولها للسم، وإذا كانت بالسم (مثل 50 أو 100 أو 200) تبقى كما هي
  return n <= 10 ? n * 100 : n;
}

export function calculateWorkOrderPrice({ pricingType, quantity, lengthM, widthM, unitPrice }) {
  const price = Number(unitPrice || 0);
  const qty = Math.max(0.001, Number(quantity || 1));

  if (pricingType === "letters_50cm") {
    const dimA = toCm(lengthM);
    const dimB = toCm(widthM);
    const widthCm = Math.max(dimA, dimB);
    const heightCm = Math.min(dimA, dimB);

    if (widthCm <= 0 && heightCm <= 0) {
      return { measuredMeters: 0, totalPrice: 0 };
    }

    const effectiveWidthCm = widthCm > 0 ? widthCm : heightCm;
    const effectiveHeightCm = heightCm > 0 ? heightCm : 50;
    const steps50 = Math.max(1, Math.ceil(effectiveHeightCm / 50));

    let calculatedCm = effectiveWidthCm;
    if (steps50 === 2) {
      calculatedCm = effectiveWidthCm;
    } else if (steps50 === 3) {
      calculatedCm = effectiveWidthCm + 50;
    } else if (steps50 >= 4) {
      calculatedCm = effectiveWidthCm * (steps50 - 2);
    }

    const meters = (calculatedCm / 100) * qty;
    return {
      measuredMeters: Number(meters.toFixed(3)),
      totalPrice: Number((meters * price).toFixed(2)),
    };
  }

  if (pricingType === "meter") {
    const l = Number(lengthM || 0);
    const w = Number(widthM || 0);
    const meters = (l > 0 && w > 0 ? l * w : Math.max(l, w)) * qty;
    return {
      measuredMeters: Number(meters.toFixed(3)),
      totalPrice: Number((meters * price).toFixed(2)),
    };
  }

  return {
    measuredMeters: 0,
    totalPrice: Number((qty * price).toFixed(2)),
  };
}

export const ROLE_LABELS = {
  owner: "صاحب الشركة",
  accounting: "إدارة / حسابات",
  warehouse: "مخزن",
  technician: "فني / مهندس",
};

export const DEPT_LABELS = {
  cutting: "تجهيز / تقطيع",
  welding: "لحام",
  painting: "دهان / تشطيب",
  finishing: "فينش وتجميع",
  general: "عام",
};

export const WO_STATUS_LABELS = {
  new: "جديد",
  in_progress: "قيد التنفيذ",
  ready: "جاهز",
  delivered: "تم التسليم",
};

export const DEFAULT_STAGES = [
  { stage_name: "تجهيز / تقطيع", department: "cutting", stage_order: 1 },
  { stage_name: "لحام", department: "welding", stage_order: 2 },
  { stage_name: "دهان / تشطيب", department: "painting", stage_order: 3 },
  { stage_name: "فينش وتجميع", department: "finishing", stage_order: 4 },
  { stage_name: "جاهز للتسليم", department: "general", stage_order: 5 },
];
