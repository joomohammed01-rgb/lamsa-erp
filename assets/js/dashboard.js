import { supabase } from "./config.js";
import { initSession } from "./auth-guard.js";
import { formatMoney, todayISO } from "./formatters.js";

const OPTIONAL_TABLES = new Set([
  "project_payments",
  "suppliers",
  "supplier_invoices",
  "supplier_payments",
  "payroll_weeks",
  "payroll_entries",
]);

function isMissingTableError(err) {
  const msg = String(err?.message || "").toLowerCase();
  const code = String(err?.code || "");
  return (
    code === "PGRST205" ||
    code === "42P01" ||
    msg.includes("schema cache") ||
    msg.includes("does not exist")
  );
}

async function safeSelect(queryPromise, tableName = "") {
  try {
    const res = await queryPromise;
    const error = res?.error || null;
    if (error && OPTIONAL_TABLES.has(tableName) && isMissingTableError(error)) {
      return { data: [], error: null };
    }
    return {
      data: Array.isArray(res?.data) ? res.data : [],
      error,
    };
  } catch (err) {
    return { data: [], error: { message: err?.message || String(err) } };
  }
}
