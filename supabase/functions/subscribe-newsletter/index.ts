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

function normalizeEmail(value: unknown) {
  return String(value || "").trim().toLowerCase();
}

function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

function cleanText(value: unknown, limit = 120) {
  return String(value || "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, limit);
}

function onlyDigits(value: unknown, limit = 20) {
  return String(value || "").replace(/\D/g, "").slice(0, limit);
}

function normalizeSubscriptionType(value: unknown) {
  const type = String(value || "newsletter").trim();
  if (["newsletter", "daily_briefing", "marketing"].includes(type)) return type;
  return "newsletter";
}

const ALLOWED_CATEGORIES = new Set(["mercados", "economia", "empresas", "geopolitica", "opiniao", "agro"]);

function normalizeCategories(value: unknown) {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(
    value
      .map((item) => String(item || "").trim())
      .filter((item) => ALLOWED_CATEGORIES.has(item)),
  ));
}

function getTemplateId(type: string) {
  if (type === "daily_briefing") return Deno.env.get("SENDGRID_TEMPLATE_DAILY_DIGEST_WELCOME");
  return Deno.env.get("SENDGRID_TEMPLATE_NEWSLETTER_WELCOME");
}

function getAsmGroupId(type: string) {
  const value = type === "daily_briefing"
    ? Deno.env.get("SENDGRID_ASM_DAILY_BRIEFING_GROUP_ID")
    : type === "marketing"
      ? Deno.env.get("SENDGRID_ASM_MARKETING_GROUP_ID")
      : Deno.env.get("SENDGRID_ASM_NEWSLETTER_GROUP_ID");
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

async function sendWelcomeEmail(email: string, name: string, type: string) {
  const apiKey = Deno.env.get("SENDGRID_API_KEY");
  const fromEmail = Deno.env.get("SENDGRID_FROM_EMAIL") || "news@asnoticias.es";
  const templateId = getTemplateId(type);
  const asmGroupId = getAsmGroupId(type);
  if (!apiKey) return;

  const payload = templateId ? {
    personalizations: [{
      to: [{ email }],
      dynamic_template_data: {
        first_name: name.split(" ")[0] || "",
        site_url: "https://asnoticias.es",
      },
    }],
    from: { email: fromEmail, name: "AS Noticias" },
    template_id: templateId,
    ...(asmGroupId ? { asm: { group_id: asmGroupId, groups_to_display: [asmGroupId] } } : {}),
  } : {
    personalizations: [{ to: [{ email }] }],
    from: { email: fromEmail, name: "AS Noticias" },
    subject: type === "daily_briefing" ? "Tu resumen editorial de AS Noticias está confirmado" : "Inscrição confirmada no AS Noticias",
    ...(asmGroupId ? { asm: { group_id: asmGroupId, groups_to_display: [asmGroupId] } } : {}),
    content: [{
      type: "text/html",
      value: `
        <div style="font-family:Arial,sans-serif;background:#f7f4ef;padding:28px;color:#191714">
          <div style="max-width:620px;margin:0 auto;background:#fff;border:1px solid #e8e1d7;border-radius:10px;overflow:hidden">
            <div style="padding:24px;border-bottom:1px solid #eee6dc">
              <strong style="font-size:22px;color:#191714">AS Noticias</strong>
            </div>
            <div style="padding:28px">
              <h1 style="font-size:24px;line-height:1.2;margin:0 0 12px">${type === "daily_briefing" ? "Briefing confirmado" : "Inscrição confirmada"}</h1>
              <p style="font-size:16px;line-height:1.6;margin:0 0 18px;color:#4c4741">
                ${type === "daily_briefing" ? "Você receberá o resumo editorial do AS Noticias com os principais movimentos de Archena, Valle de Ricote y Murcia." : "Você entrou na newsletter do AS Noticias. A partir de agora, quando uma nova notícia relevante for publicada, você poderá receber o alerta direto no email."}
              </p>
              <a href="https://asnoticias.es" style="display:inline-block;background:#087ea4;color:#fff;text-decoration:none;padding:12px 18px;border-radius:8px;font-weight:bold">Acessar AS Noticias</a>
            </div>
          </div>
        </div>
      `,
    }],
  };

  await fetch("https://api.sendgrid.com/v3/mail/send", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ success: false, error: "Method not allowed" }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    if (String(body.company_alt || "").trim()) return json({ success: true });

    const email = normalizeEmail(body.email);
    if (!isValidEmail(email)) return json({ success: false, error: "Email inválido" }, 400);
    const subscriptionType = normalizeSubscriptionType(body.subscription_type);
    const firstName = cleanText(body.first_name, 60);
    const lastName = cleanText(body.last_name, 80);
    const name = cleanText(body.name || `${firstName} ${lastName}`, 100);
    const phoneCountryCode = cleanText(body.phone_country_code, 12);
    const phoneCountryName = cleanText(body.phone_country_name, 80);
    const phoneAreaCode = onlyDigits(body.phone_area_code, 8);
    const phoneNumber = onlyDigits(body.phone_number, 20);
    const alertCategories = normalizeCategories(body.alert_categories);

    if (!name) return json({ success: false, error: "Nome obrigatório" }, 400);
    if (subscriptionType === "newsletter" && alertCategories.length === 0) {
      return json({ success: false, error: "Selecione pelo menos uma categoria" }, 400);
    }
    if (subscriptionType === "daily_briefing" && (!firstName || !lastName || !phoneCountryCode || !phoneNumber)) {
      return json({ success: false, error: "Telefone obrigatório" }, 400);
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: existing, error: existingError } = await supabase
      .from("newsletter_subscribers")
      .select("subscription_types, alert_categories")
      .eq("email", email)
      .maybeSingle();
    if (existingError) throw existingError;

    const previousTypes = Array.isArray(existing?.subscription_types) ? existing.subscription_types : [];
    const subscriptionTypes = Array.from(new Set([...previousTypes, subscriptionType]));
    const now = new Date().toISOString();
    const subscriberPayload = {
      email,
      name,
      first_name: firstName || name.split(" ")[0] || null,
      last_name: lastName || null,
      subscription_types: subscriptionTypes,
      status: "active",
      source: body.source || "site",
      confirmed_at: now,
      ...(subscriptionType === "newsletter" ? {
        alert_categories: alertCategories,
        newsletter_subscribed_at: now,
      } : {}),
      ...(subscriptionType === "daily_briefing" ? {
        phone_country_code: phoneCountryCode,
        phone_country_name: phoneCountryName,
        phone_area_code: phoneAreaCode,
        phone_number: phoneNumber,
        daily_briefing_subscribed_at: now,
      } : {}),
      ...(subscriptionType === "marketing" ? { marketing_subscribed_at: now } : {}),
      unsubscribed_at: null,
    };

    const { error } = await supabase
      .from("newsletter_subscribers")
      .upsert(subscriberPayload, { onConflict: "email" });

    if (error) throw error;
    await sendWelcomeEmail(email, name, subscriptionType);

    return json({ success: true });
  } catch (error) {
    console.error("subscribe-newsletter error", error);
    return json({ success: false, error: "Não foi possível concluir a inscrição" }, 500);
  }
});
