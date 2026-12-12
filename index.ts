// supabase/functions/create-employee/index.ts
// دالة إنشاء حساب موظف جديد من داخل نظام لمسة برقم التليفون وكلمة المرور
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function normalizePhone(rawPhone: string): string {
  const digits = (rawPhone || "").replace(/[^0-9]/g, "");
  if (digits.startsWith("20") && digits.length >= 12) return digits;
  if (digits.startsWith("0")) return "2" + digits;
  return "20" + digits;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: callerData, error: callerErr } = await userClient.auth.getUser();
    if (callerErr || !callerData?.user) {
      return new Response(JSON.stringify({ error: "غير مصرح بالدخول" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data: callerProfile } = await adminClient
      .from("profiles")
      .select("role, full_name, is_active")
      .eq("id", callerData.user.id)
      .single();

    if (!callerProfile || !callerProfile.is_active || callerProfile.role !== "owner") {
      return new Response(JSON.stringify({ error: "إنشاء الحسابات متاح لصاحب الشركة فقط" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { full_name, phone, password, role, department } = await req.json();
    if (!full_name || !phone || !password || !role) {
      return new Response(JSON.stringify({ error: "يرجى إدخال الاسم ورقم التليفون وكلمة المرور والصلاحية" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const cleanPhone = (phone || "").trim();
    const normalizedPhone = normalizePhone(cleanPhone);
    const syntheticEmail = `${normalizedPhone}@lamsa.internal`;

    const { data: createdUser, error: createErr } = await adminClient.auth.admin.createUser({
      email: syntheticEmail,
      password,
      email_confirm: true,
      user_metadata: { full_name, phone: cleanPhone, role },
    });

    if (createErr) {
      return new Response(JSON.stringify({ error: createErr.message }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const newUserId = createdUser.user.id;
    const { error: profErr } = await adminClient.from("profiles").insert({
      id: newUserId,
      full_name: full_name.trim(),
      phone: cleanPhone,
      role,
      department: role === "technician" ? (department || "general") : null,
      is_active: true,
    });

    if (profErr) {
      await adminClient.auth.admin.deleteUser(newUserId);
      return new Response(JSON.stringify({ error: profErr.message }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    await adminClient.from("audit_logs").insert({
      actor_id: callerData.user.id,
      actor_name: callerProfile.full_name,
      action: "إنشاء حساب موظف",
      entity_type: "profiles",
      entity_id: newUserId,
      details: { full_name: full_name.trim(), phone: cleanPhone, role, department },
    });

    return new Response(
      JSON.stringify({ ok: true, user_id: newUserId, phone: cleanPhone }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
