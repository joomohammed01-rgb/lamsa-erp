// إعدادات Supabase وتحويل رقم التليفون للدخول
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

export const SUPABASE_URL = "https://lhyfzbdzppcbwipqdzkv.supabase.co";
export const SUPABASE_ANON_KEY = "sb_publishable_vpkNzG861kogYQq2bRpAcw_LfbWt316";
export const SCREENSHOT_BUCKET = "work-order-screenshots";
export const INTERNAL_DOMAIN = "login.lamsa.example.com";

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export function normalizePhoneForAuth(rawPhone) {
  const digits = String(rawPhone || "").replace(/[^0-9]/g, "");
  if (!digits) return "";
  // الحفاظ على الصيغة المحلية (مثال: 01063292810) لمطابقة حسابات Auth الحالية
  if (digits.startsWith("20") && digits.length >= 12) return "0" + digits.slice(2);
  return digits;
}

export function phoneToAuthEmail(rawPhone) {
  const normalized = normalizePhoneForAuth(rawPhone);
  return normalized ? `${normalized}@${INTERNAL_DOMAIN}` : "";
}
