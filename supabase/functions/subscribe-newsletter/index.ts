import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SITE_URL = (Deno.env.get("SITE_URL") || "https://asnoticias.es").replace(/\/+$/, "");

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
  const email = String(value || "").trim().toLowerCase();
  const [local, domain] = email.split("@");
  if (!local || !domain) return email;
  return `${local.replace(/\+.*/, "")}@${domain}`;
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

async function hmacSha256Hex(message: string, secret: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return Array.from(new Uint8Array(signature))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function createUnsubscribeUrl(email: string, type = "newsletter") {
  const secret = Deno.env.get("NEWSLETTER_UNSUBSCRIBE_SECRET")
    || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
    || Deno.env.get("SENDGRID_API_KEY")
    || "asnoticias-newsletter-unsubscribe";
  const normalizedEmail = normalizeEmail(email);
  const token = await hmacSha256Hex(`${normalizedEmail}:${type}`, secret);
  const url = new URL(`${SITE_URL}/api/newsletter-unsubscribe`);
  url.searchParams.set("email", normalizedEmail);
  url.searchParams.set("type", type);
  url.searchParams.set("token", token);
  return url.toString();
}

function sendgridUnsubscribeTracking(unsubscribeUrl: string) {
  const escapedUrl = unsubscribeUrl.replace(/"/g, "%22");
  return {
    enable: true,
    text: `Recibes este email porque estás suscrito a AS Noticias. Para darte de baja, entra en ${unsubscribeUrl}`,
    html: `<p style="margin:24px 0 0;padding:16px 0 0;border-top:1px solid #e5e7eb;color:#6b7280;font-family:Arial,sans-serif;font-size:12px;line-height:18px;text-align:center;">Recibes este email porque estás suscrito a AS Noticias.<br><a href="${escapedUrl}" style="color:#087ea4;text-decoration:underline;">Darte de baja de estos emails</a></p>`,
  };
}

async function sendWelcomeEmail(email: string, firstName: string, type: string) {
  const apiKey = Deno.env.get("SENDGRID_API_KEY");
  const fromEmail = Deno.env.get("SENDGRID_FROM_EMAIL") || "news@asnoticias.es";
  const templateId = getTemplateId(type);
  if (!apiKey) throw new Error("SENDGRID_API_KEY no configurada");
  if (!templateId) throw new Error("Template SendGrid de newsletter no configurado");
  const unsubscribeUrl = await createUnsubscribeUrl(email, type);

  const payload = {
    headers: {
      "List-Unsubscribe": `<${unsubscribeUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
    personalizations: [{
      to: [{ email }],
      dynamic_template_data: {
        first_name: firstName || "",
        greeting: firstName ? `Hola, ${firstName}.` : "Hola.",
        site_url: SITE_URL,
        unsubscribe_url: unsubscribeUrl,
      },
    }],
    from: { email: fromEmail, name: "AS Noticias" },
    template_id: templateId,
    tracking_settings: {
      click_tracking: { enable: false, enable_text: false },
      open_tracking: { enable: false },
      subscription_tracking: sendgridUnsubscribeTracking(unsubscribeUrl),
    },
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
    const combinedName = cleanText(`${firstName} ${lastName}`, 100);
    const name = cleanText(body.name || combinedName, 100);
    const phoneCountryCode = cleanText(body.phone_country_code, 12);
    const phoneCountryName = cleanText(body.phone_country_name, 80);
    const phoneAreaCode = onlyDigits(body.phone_area_code, 8);
    const phoneNumber = onlyDigits(body.phone_number, 20);
    const alertCategories = normalizeCategories(body.alert_categories);

    if (subscriptionType === "daily_briefing" && (!firstName || !lastName || !phoneCountryCode || !phoneNumber)) {
      return json({ success: false, error: "Teléfono obligatorio" }, 400);
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: existing, error: existingError } = await supabase
      .from("newsletter_subscribers")
      .select("subscription_types, alert_categories, status")
      .eq("email", email)
      .maybeSingle();
    if (existingError) throw existingError;

    const previousTypes = Array.isArray(existing?.subscription_types) ? existing.subscription_types : [];
    const alreadyActiveForType = existing?.status === "active" && previousTypes.includes(subscriptionType);
    const subscriptionTypes = Array.from(new Set([...previousTypes, subscriptionType]));
    const now = new Date().toISOString();
    const subscriberPayload = {
      email,
      name: name || null,
      first_name: firstName || null,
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
    if (!alreadyActiveForType) await sendWelcomeEmail(email, firstName, subscriptionType);

    return json({ success: true });
  } catch (error) {
    console.error("subscribe-newsletter error", error);
    return json({ success: false, error: "No se pudo completar la suscripción" }, 500);
  }
});
