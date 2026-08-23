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

const ALLOWED_CATEGORIES = new Set(["archena", "valle_de_ricote", "murcia", "deportes", "salud", "comercio", "fiestas", "opinion"]);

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
  if (!apiKey) throw new Error("SENDGRID_API_KEY no configurada");
  if (!templateId) throw new Error("Template SendGrid de newsletter no configurado");

  const payload = {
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ success: false, error: "Method not allowed" }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    if (String(body.company_alt || "").trim()) return json({ success: true });

    const email = normalizeEmail(body.email);
    if (!isValidEmail(email)) return json({ success: false, error: "Email no válido" }, 400);
    const subscriptionType = normalizeSubscriptionType(body.subscription_type);
    const firstName = cleanText(body.first_name, 60);
    const lastName = cleanText(body.last_name, 80);
    const fallbackName = email.split("@")[0] || "Lector AS Noticias";
    const combinedName = cleanText(`${firstName} ${lastName}`, 100);
    const name = cleanText(body.name || combinedName || fallbackName, 100);
    const phoneCountryCode = cleanText(body.phone_country_code, 12);
    const phoneCountryName = cleanText(body.phone_country_name, 80);
    const phoneAreaCode = onlyDigits(body.phone_area_code, 8);
    const phoneNumber = onlyDigits(body.phone_number, 20);
    const alertCategories = normalizeCategories(body.alert_categories);

    if (!name) return json({ success: false, error: "Nombre obligatorio" }, 400);
    if (subscriptionType === "daily_briefing" && (!firstName || !lastName || !phoneCountryCode || !phoneNumber)) {
      return json({ success: false, error: "Teléfono obligatorio" }, 400);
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
        alert_categories: alertCategories.length ? alertCategories : ["archena", "valle_de_ricote", "murcia"],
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
    return json({ success: false, error: "No se pudo completar la suscripción" }, 500);
  }
});
