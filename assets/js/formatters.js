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

export function calculateWorkOrderPrice({ pricingType, quantity, lengthM, widthM, unitPrice }) {
  const price = Number(unitPrice || 0);
  const qty = Math.max(0.001, Number(quantity || 1));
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
