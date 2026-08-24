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

function accessRedirectUrl() {
  return `${siteUrl()}/login?modo=crear-contrasena`;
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
  if (!apiKey) throw new Error("SendGrid API key not configured");
  if (!templateId) throw new Error("SendGrid password template not configured");

  const isFirstAccess = purpose === "first_access";
  const dynamicData = isFirstAccess
    ? {
      subject: isEditorial ? "Tu primer acceso al panel AS Noticias" : "Tu primer acceso a AS Noticias",
      preheader: isEditorial ? "Crea tu contraseña para acceder al panel editorial." : "Crea tu contraseña para acceder a tu cuenta.",
      eyebrow: isEditorial ? "Panel editorial" : "Cuenta AS Noticias",
      title: isEditorial ? "Tu acceso editorial está listo" : "Tu cuenta está lista",
      intro: isEditorial
        ? "Hola. Tu acceso al panel editorial de AS Noticias ha sido creado."
        : "Hola. Tu acceso a AS Noticias ha sido creado.",
      body: isEditorial
        ? "Usa el botón de abajo para crear tu contraseña. Después podrás entrar normalmente desde Acceso en el portal."
        : "Usa el botón de abajo para crear tu contraseña. Después podrás entrar normalmente desde Acceso en el portal.",
      button_label: "Crear mi contraseña",
      access_url: resetUrl,
      note: "Este enlace caduca por seguridad. Si vence, solicita un nuevo acceso desde la pantalla de acceso.",
    }
    : {
      subject: "Crea una nueva contraseña en AS Noticias",
      preheader: "Usa este enlace para crear una nueva contraseña.",
      eyebrow: isEditorial ? "Acceso editorial" : "Cuenta AS Noticias",
      title: "Crea una nueva contraseña",
      intro: "Hemos recibido una solicitud para crear una nueva contraseña en AS Noticias.",
      body: "Usa el botón de abajo para continuar. Si no lo has solicitado, puedes ignorar este email.",
      button_label: "Crear nueva contraseña",
      access_url: resetUrl,
      note: "Por seguridad, este enlace caduca en poco tiempo.",
    };

  const payload = {
    personalizations: [{
      to: [{ email }],
      dynamic_template_data: dynamicData,
    }],
    from: { email: fromEmail, name: "AS Noticias" },
    template_id: templateId,
    ...accessLinkTrackingDisabled,
  };

  const response = await fetch("https://api.sendgrid.com/v3/mail/send", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(`SendGrid ${response.status}: ${await response.text()}`);
}

function forcePortalRedirect(actionLink: string) {
  try {
    const url = new URL(actionLink);
    url.searchParams.set("redirect_to", accessRedirectUrl());
    return url.toString();
  } catch {
    return actionLink;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ success: false, error: "Method not allowed" }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    const email = normalizeEmail(body.email);
    const purpose = normalizePurpose(body.purpose);

    if (!isValidEmail(email)) {
      return json({ success: false, error: "Email no válido" }, 400);
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data, error } = await supabase.auth.admin.generateLink({
      type: "recovery",
      email,
      options: { redirectTo: accessRedirectUrl() },
    });

    if (error) {
      if (looksLikeMissingUser(error)) return json({ success: true });
      throw error;
    }

    const resetUrl = data.properties?.action_link ? forcePortalRedirect(data.properties.action_link) : "";
    if (!resetUrl) throw new Error("Missing recovery link");

    const { data: editorialProfile } = await supabase
      .from("editorial_profiles")
      .select("id, active")
      .eq("email", email)
      .maybeSingle();

    await sendAccessEmail(email, resetUrl, purpose, editorialProfile?.active === true);
    return json({ success: true });
  } catch (error) {
    console.error("request-password-reset error", error);
    return json({ success: false, error: "No se pudo enviar el acceso" }, 500);
  }
});
