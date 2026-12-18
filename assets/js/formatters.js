function normalizeCm(val) {
  const n = Number(val || 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export const DEPT_LABELS = {
  general: "عام",
  cutting: "تجهيز / تقطيع",
  welding: "لحام",
  painting: "دهان / تشطيب",
  finishing: "فينش وتجميع",
  ready: "جاهز للتسليم",
  accounting: "محاسبة",
};

export const DEFAULT_STAGES = [
  { stage_name: "تجهيز / تقطيع", department: "cutting", stage_order: 1 },
  { stage_name: "لحام", department: "welding", stage_order: 2 },
  { stage_name: "دهان / تشطيب", department: "painting", stage_order: 3 },
  { stage_name: "فينش وتجميع", department: "finishing", stage_order: 4 },
  { stage_name: "جاهز للتسليم", department: "ready", stage_order: 5 },
];

export function todayISO() {
  const now = new Date();
  const offsetMs = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offsetMs).toISOString().slice(0, 10);
}

export function formatMoney(value, currency = "ج.م") {
  const num = Number(value || 0);
  const safeNum = Number.isFinite(num) ? num : 0;
  const formatted = safeNum.toLocaleString("ar-EG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return currency ? `${formatted} ${currency}` : formatted;
}

export function calculateWorkOrderPrice({
  pricingType,
  quantity,
  lengthM,
  widthM,
  unitPrice,
}) {
  const price = Number(unitPrice || 0);
  const qty = Math.max(0.001, Number(quantity || 1));

  if (pricingType === "letters_50cm") {
    const dimA = normalizeCm(lengthM);
    const dimB = normalizeCm(widthM);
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
    const lCm = normalizeCm(lengthM);
    const wCm = normalizeCm(widthM);
    const lM = lCm / 100;
    const wM = wCm / 100;
    const meters = (lM > 0 && wM > 0 ? lM * wM : Math.max(lM, wM)) * qty;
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
