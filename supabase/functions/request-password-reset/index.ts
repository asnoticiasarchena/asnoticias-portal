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

function siteUrl() {
  return (Deno.env.get("SITE_URL") || "https://asnoticias.es").replace(/\/+$/, "");
}

function normalizeEmail(value: unknown) {
  return String(value || "").trim().toLowerCase();
}

function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

function normalizePurpose(value: unknown) {
  return value === "first_access" ? "first_access" : "reset";
}

const accessLinkTrackingDisabled = {
  tracking_settings: {
    click_tracking: { enable: false, enable_text: false },
    open_tracking: { enable: false },
    subscription_tracking: { enable: false },
  },
};

function looksLikeMissingUser(error: unknown) {
  const message = error instanceof Error ? error.message : String(error || "");
  return /not found|no user|user.*missing/i.test(message);
}

async function sendAccessEmail(
  email: string,
  resetUrl: string,
  purpose: "first_access" | "reset",
  isEditorial: boolean,
) {
  const apiKey = Deno.env.get("SENDGRID_API_KEY");
  const fromEmail = Deno.env.get("SENDGRID_FROM_EMAIL") || "news@asnoticias.es";
  const templateId = Deno.env.get("SENDGRID_TEMPLATE_PASSWORD_RESET");
  if (!apiKey || !templateId) throw new Error("SendGrid access template não configurado");

  const isFirstAccess = purpose === "first_access";
  const dynamicData = isFirstAccess
    ? {
      subject: isEditorial ? "Seu primeiro acesso ao painel AS Noticias" : "Seu primeiro acesso ao AS Noticias",
      preheader: isEditorial ? "Crie sua senha para acessar o painel editorial." : "Crie sua senha para acessar sua conta.",
      eyebrow: isEditorial ? "Painel editorial" : "Conta AS Noticias",
      title: isEditorial ? "Seu acesso editorial está pronto" : "Sua conta está pronta",
      intro: isEditorial
        ? "Olá. Seu acesso ao painel editorial do AS Noticias foi criado."
        : "Olá. Seu acesso ao AS Noticias foi criado.",
      body: isEditorial
        ? "Use o botão abaixo para criar sua senha. Depois disso, você entra normalmente pelo Login do portal."
        : "Use o botão abaixo para criar sua senha. Depois disso, você entra normalmente pelo Login do portal.",
      button_label: "Criar minha senha",
      access_url: resetUrl,
      note: "Este link expira por segurança. Se ele vencer, peça um novo acesso na tela de login.",
    }
    : {
      subject: "Crie uma nova senha no AS Noticias",
      preheader: "Use este link para criar uma nova senha.",
      eyebrow: isEditorial ? "Acesso editorial" : "Conta AS Noticias",
      title: "Crie uma nova senha",
      intro: "Recebemos uma solicitação para criar uma nova senha no AS Noticias.",
      body: "Use o botão abaixo para continuar. Se você não pediu isso, pode ignorar este email.",
      button_label: "Criar nova senha",
      access_url: resetUrl,
      note: "Por segurança, este link expira em pouco tempo.",
    };

  const response = await fetch("https://api.sendgrid.com/v3/mail/send", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      personalizations: [{
        to: [{ email }],
        dynamic_template_data: dynamicData,
      }],
      from: { email: fromEmail, name: "AS Noticias" },
      template_id: templateId,
      ...accessLinkTrackingDisabled,
    }),
  });
  if (!response.ok) throw new Error(`SendGrid ${response.status}: ${await response.text()}`);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ success: false, error: "Method not allowed" }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    const email = normalizeEmail(body.email);
    const purpose = normalizePurpose(body.purpose);

    if (!isValidEmail(email)) {
      return json({ success: false, error: "Email inválido" }, 400);
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data, error } = await supabase.auth.admin.generateLink({
      type: "recovery",
      email,
      options: { redirectTo: `${siteUrl()}/login?modo=criar-senha` },
    });

    if (error) {
      if (looksLikeMissingUser(error)) return json({ success: true });
      throw error;
    }

    const resetUrl = data.properties?.action_link;
    if (!resetUrl) throw new Error("Link de recuperação ausente");

    const editorialEmail = (Deno.env.get("EDITORIAL_EMAIL") || "redaccion@asnoticias.es").toLowerCase();
    await sendAccessEmail(email, resetUrl, purpose, email === editorialEmail);
    return json({ success: true });
  } catch (error) {
    console.error("request-password-reset error", error);
    return json({ success: false, error: "Falha ao enviar acesso" }, 500);
  }
});
