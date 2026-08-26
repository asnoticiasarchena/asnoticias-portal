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

type CodePurpose = "login" | "two_factor_setup";

async function sendCode(email: string, code: string, purpose: CodePurpose) {
  const apiKey = Deno.env.get("SENDGRID_API_KEY");
  const fromEmail = Deno.env.get("SENDGRID_FROM_EMAIL") || "news@asnoticias.es";
  const templateId = Deno.env.get("SENDGRID_TEMPLATE_ACCOUNT_LOGIN_CODE");
  if (!apiKey) throw new Error("SENDGRID_API_KEY no configurada");
  if (!templateId) throw new Error("Template SendGrid de código no configurado");

  const subject = purpose === "two_factor_setup"
    ? "Código para activar dos pasos"
    : "Código de acceso AS Noticias";
  const preheader = purpose === "two_factor_setup"
    ? "Confirma la activación de la verificación en dos pasos de tu cuenta AS Noticias."
    : "Confirma el acceso a tu cuenta AS Noticias.";
  const bodyText = purpose === "two_factor_setup"
    ? "Usa el código de abajo para activar la verificación en dos pasos de tu cuenta AS Noticias. Caduca en 10 minutos."
    : "Usa el código de abajo para completar el acceso a tu cuenta AS Noticias. Caduca en 10 minutos.";
  const securityText = "Si no has solicitado este código, ignora este email.";

  const templateBody = {
    personalizations: [{
      to: [{ email }],
	      dynamic_template_data: {
	        code,
          subject,
          preheader,
          eyebrow: "Cuenta AS Noticias",
          area: "Cuenta AS Noticias",
          title: "Confirma tu acceso",
          headline: "Confirma tu acceso",
          body: bodyText,
          intro: bodyText,
          message: bodyText,
          security_note: securityText,
          footer_note: securityText,
          expires_in: "10 minutos",
	      },
    }],
    from: { email: fromEmail, name: "AS Noticias" },
    template_id: templateId,
    tracking_settings: {
      click_tracking: { enable: false, enable_text: false },
      open_tracking: { enable: false },
      subscription_tracking: { enable: false },
    },
  };

  const send = async (body: unknown) => await fetch("https://api.sendgrid.com/v3/mail/send", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  const response = await send(templateBody);
  if (!response.ok) throw new Error(`SendGrid ${response.status}: ${await response.text()}`);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ success: false, error: "Method not allowed" }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    const purpose: CodePurpose = body.purpose === "two_factor_setup" ? "two_factor_setup" : "login";
    const authHeader = req.headers.get("Authorization") || "";
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const otpSecret = Deno.env.get("EDITORIAL_OTP_SECRET")!;

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData } = await userClient.auth.getUser();
    if (!userData.user?.email) return json({ success: false, error: "No autorizado" }, 401);

    const supabase = createClient(supabaseUrl, serviceKey);
	    const { data: editorialProfile } = await supabase
	      .from("editorial_profiles")
	      .select("id, active")
	      .eq("id", userData.user.id)
	      .maybeSingle();
	    const { data: readerProfile } = await supabase
	      .from("reader_profiles")
	      .select("id")
	      .eq("id", userData.user.id)
	      .maybeSingle();
	    if (!editorialProfile?.active && !readerProfile?.id) return json({ success: false, error: "No autorizado" }, 403);

    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0");
    const codeHash = await sha256(`${userData.user.id}:${code}:${otpSecret}`);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    await supabase
      .from("editorial_login_codes")
      .update({ consumed_at: new Date().toISOString() })
      .eq("user_id", userData.user.id)
      .is("consumed_at", null);

    const { error } = await supabase.from("editorial_login_codes").insert({
      user_id: userData.user.id,
      code_hash: codeHash,
      expires_at: expiresAt,
    });
    if (error) throw error;

    await sendCode(userData.user.email, code, purpose);
    return json({ success: true });
  } catch (error) {
    console.error("send-editorial-login-code error", error);
    return json({ success: false, error: "No se pudo enviar el código" }, 500);
  }
});
