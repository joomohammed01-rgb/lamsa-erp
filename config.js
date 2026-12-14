// إعدادات Supabase وتحويل رقم التليفون للدخول
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

export const SUPABASE_URL = "export const SUPABASE_URL = "https://oifslwpnbjafaphifwck.supabase.co";
export const SUPABASE_ANON_KEY = "sb_publishable_oTtlLQJc7YZpceOvVLdavA_1SQGBdHB";
export const SCREENSHOT_BUCKET = "work-order-screenshots";
export const INTERNAL_DOMAIN = "lamsa.internal";

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export function normalizePhoneForAuth(rawPhone) {
  const digits = String(rawPhone || "").replace(/[^0-9]/g, "");
  if (!digits) return "";
  if (digits.startsWith("20") && digits.length >= 12) return digits;
  if (digits.startsWith("0")) return "2" + digits;
  return "20" + digits;
}

export function phoneToAuthEmail(rawPhone) {
  const normalized = normalizePhoneForAuth(rawPhone);
  return normalized ? `${normalized}@${INTERNAL_DOMAIN}` : "";
}
