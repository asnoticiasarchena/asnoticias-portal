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
  if (!apiKey) throw new Error("SENDGRID_API_KEY ausente");

  const subject = purpose === "two_factor_setup"
    ? "Código para ativar duas etapas"
    : "Código de acesso AS Noticias";
  const preheader = purpose === "two_factor_setup"
    ? "Confirme a ativação da verificação em duas etapas da sua conta AS Noticias."
    : "Confirme o acesso à sua conta AS Noticias.";
  const bodyText = purpose === "two_factor_setup"
    ? "Use o código abaixo para ativar a verificação em duas etapas da sua conta AS Noticias. Ele expira em 10 minutos."
    : "Use o código abaixo para concluir o acesso à sua conta AS Noticias. Ele expira em 10 minutos.";
  const securityText = "Se você não solicitou este código, ignore este email.";

  const fallbackBody = {
    personalizations: [{ to: [{ email }] }],
    from: { email: fromEmail, name: "AS Noticias" },
    subject,
    content: [{
      type: "text/html",
      value: `
        <!doctype html>
        <html lang="es-ES">
        <body style="margin:0;background:#ffffff;color:#111111;font-family:Arial,Helvetica,sans-serif;">
          <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#ffffff;">
            <tr>
              <td align="center">
                <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="max-width:560px;background:#ffffff;">
                  <tr>
                    <td style="padding:32px 24px 18px;border-bottom:1px solid #eeeeee;">
                      <div style="font-family:Georgia,serif;font-size:24px;font-weight:700;color:#111111;">AS Noticias</div>
                      <div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#777777;margin-top:6px;">Mercados e economia global</div>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:30px 24px 34px;">
                      <p style="margin:0 0 12px;color:#777777;font-size:12px;font-weight:bold;letter-spacing:.08em;text-transform:uppercase">Conta AS Noticias</p>
                      <h1 style="margin:0 0 16px;font-family:Georgia,serif;font-size:30px;line-height:1.18;color:#111111;">Confirme seu acesso</h1>
                      <p style="font-size:16px;line-height:1.7;color:#333333;margin:0 0 24px;">${bodyText}</p>
                      <div style="font-family:Arial,Helvetica,sans-serif;font-size:36px;line-height:1;letter-spacing:.24em;font-weight:700;color:#111111;border-top:1px solid #eeeeee;border-bottom:1px solid #eeeeee;padding:20px 0;text-align:center;">${code}</div>
                      <p style="font-size:13px;line-height:1.6;color:#777777;margin:22px 0 0;">${securityText}</p>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:18px 24px 34px;border-top:1px solid #eeeeee;color:#777777;font-size:12px;line-height:1.6;">AS Noticias. Informação de marketing, branding e tecnologia.</td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </body>
        </html>
      `,
    }],
  };

  const templateBody = templateId ? {
    personalizations: [{
      to: [{ email }],
	      dynamic_template_data: {
	        code,
          subject,
          preheader,
          eyebrow: "Conta AS Noticias",
          area: "Conta AS Noticias",
          title: "Confirme seu acesso",
          headline: "Confirme seu acesso",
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
  } : null;

  const send = async (body: unknown) => await fetch("https://api.sendgrid.com/v3/mail/send", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  let response = templateBody ? await send(templateBody) : await send(fallbackBody);
  if (!response.ok && templateBody) {
    console.error(`SendGrid template failed ${response.status}: ${await response.text()}`);
    response = await send(fallbackBody);
  }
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
    if (!userData.user?.email) return json({ success: false, error: "Não autorizado" }, 401);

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
	    if (!editorialProfile?.active && !readerProfile?.id) return json({ success: false, error: "Não autorizado" }, 403);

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
    return json({ success: false, error: "Falha ao enviar código" }, 500);
  }
});
