import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function sha256(value: string) {
  const buffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(buffer)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ success: false, error: "Method not allowed" }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    const code = String(body.code || "").replace(/\D/g, "");
    if (code.length !== 6) return json({ success: false, error: "Código inválido" }, 400);

    const authHeader = req.headers.get("Authorization") || "";
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const otpSecret = Deno.env.get("EDITORIAL_OTP_SECRET")!;

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData } = await userClient.auth.getUser();
    if (!userData.user) return json({ success: false, error: "Não autorizado" }, 401);

    const codeHash = await sha256(`${userData.user.id}:${code}:${otpSecret}`);
    const supabase = createClient(supabaseUrl, serviceKey);
    const { data: record, error } = await supabase
      .from("editorial_login_codes")
      .select("id, expires_at")
      .eq("user_id", userData.user.id)
      .eq("code_hash", codeHash)
      .is("consumed_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) throw error;
    if (!record) return json({ success: false, error: "Código incorreto ou expirado" }, 400);

    await supabase
      .from("editorial_login_codes")
      .update({ consumed_at: new Date().toISOString() })
      .eq("id", record.id);

    return json({ success: true, verified_until: new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString() });
  } catch (error) {
    console.error("verify-editorial-login-code error", error);
    return json({ success: false, error: "Falha ao verificar código" }, 500);
  }
});
