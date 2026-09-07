import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SITE_URL = (Deno.env.get("SITE_URL") || "https://asnoticias.es").replace(/\/+$/, "");
const FROM_EMAIL = Deno.env.get("SENDGRID_FROM_EMAIL") || "news@asnoticias.es";
const FROM_NAME = Deno.env.get("SENDGRID_FROM_NAME") || "AS Noticias";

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

function cleanText(value: unknown, limit = 120) {
  return String(value || "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, limit);
}

function onlyDigits(value: unknown, limit = 20) {
  return String(value || "").replace(/\D/g, "").slice(0, limit);
}

function normalizeEmail(value: unknown) {
  return String(value || "").trim().toLowerCase();
}

function cleanImageUrl(value: unknown) {
  const raw = String(value || "").trim().slice(0, 800);
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

function splitName(name: string) {
  const parts = name.split(/\s+/).filter(Boolean);
  return {
    firstName: parts[0] || name,
    lastName: parts.slice(1).join(" "),
  };
}

function publicSlug(value: string) {
  const normalized = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return normalized || "perfil";
}

function randomId(size = 10) {
  const alphabet = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const bytes = crypto.getRandomValues(new Uint8Array(size));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

function isMissingColumn(error: unknown) {
  const candidate = error as { code?: string; message?: string; details?: string } | null;
  const text = `${candidate?.code || ""} ${candidate?.message || ""} ${candidate?.details || ""}`.toLowerCase();
  return text.includes("column") || text.includes("schema cache");
}

function looksLikeExistingUser(error: unknown) {
  const message = error instanceof Error ? error.message : String(error || "");
  return /already|registered|exists|duplicate/i.test(message);
}

async function sha256(value: string) {
  const buffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(buffer)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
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

async function createUnsubscribeUrl(email: string, type = "marketing") {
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
    text: `Recibes este email porque has creado una cuenta en AS Noticias. Para gestionar tus correos, entra en ${unsubscribeUrl}`,
    html: `<p style="margin:24px 0 0;padding:16px 0 0;border-top:1px solid #e5e7eb;color:#6b7280;font-family:Arial,sans-serif;font-size:12px;line-height:18px;text-align:center;">Recibes este email porque has creado una cuenta en AS Noticias.<br><a href="${escapedUrl}" style="color:#087ea4;text-decoration:underline;">Gestionar estos emails</a></p>`,
  };
}

function escapeHtml(value: unknown) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function readerWelcomeHtml(displayName: string, unsubscribeUrl: string) {
  const firstName = escapeHtml(splitName(displayName).firstName || displayName);
  const unsubscribe = escapeHtml(unsubscribeUrl);
  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Tu cuenta AS Noticias está lista</title>
</head>
<body style="margin:0;background:#f5f7f8;color:#111827;font-family:Arial,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f7f8;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border:1px solid #e5e7eb;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:26px 28px 14px;">
              <img src="${SITE_URL}/brand/asnoticias-logo-dark.png" width="156" alt="AS Noticias" style="display:block;width:156px;height:auto;">
            </td>
          </tr>
          <tr>
            <td style="padding:10px 28px 30px;">
              <p style="margin:0 0 10px;color:#087ea4;font-size:13px;font-weight:700;letter-spacing:.02em;text-transform:uppercase;">Cuenta creada</p>
              <h1 style="margin:0;color:#0f172a;font-size:28px;line-height:34px;font-weight:800;">Ya puedes participar en AS Noticias</h1>
              <p style="margin:18px 0 0;color:#374151;font-size:16px;line-height:25px;">Hola, ${firstName}. Tu cuenta está lista para comentar, responder y guardar tu actividad dentro del portal.</p>
              <p style="margin:14px 0 0;color:#4b5563;font-size:15px;line-height:24px;">Este correo se ha enviado con el diseño oficial de AS Noticias. No necesitas confirmar nada en Supabase.</p>
              <a href="${SITE_URL}/conta" style="display:inline-block;margin:24px 0 0;border-radius:10px;background:#087ea4;color:#ffffff;font-size:15px;font-weight:800;text-decoration:none;padding:13px 18px;">Ir a mi cuenta</a>
              <p style="margin:26px 0 0;padding-top:18px;border-top:1px solid #e5e7eb;color:#6b7280;font-size:12px;line-height:18px;text-align:center;">Puedes gestionar correos informativos de AS Noticias desde <a href="${unsubscribe}" style="color:#087ea4;text-decoration:underline;">este enlace</a>.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendReaderWelcomeEmail(email: string, displayName: string) {
  const apiKey = Deno.env.get("SENDGRID_API_KEY");
  if (!apiKey) {
    console.warn("SENDGRID_API_KEY no configurada; no se envió email de bienvenida");
    return false;
  }

  const templateId = Deno.env.get("SENDGRID_TEMPLATE_READER_WELCOME");
  const unsubscribeUrl = await createUnsubscribeUrl(email, "marketing");
  const firstName = splitName(displayName).firstName || "";
  const templateData = {
    subject: "Tu cuenta AS Noticias está lista",
    preheader: "Ya puedes comentar y participar en AS Noticias.",
    first_name: firstName,
    display_name: displayName,
    site_url: SITE_URL,
    account_url: `${SITE_URL}/conta`,
    unsubscribe_url: unsubscribeUrl,
  };
  const payload = templateId
    ? {
      headers: {
        "List-Unsubscribe": `<${unsubscribeUrl}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
      personalizations: [{
        to: [{ email }],
        dynamic_template_data: templateData,
      }],
      from: { email: FROM_EMAIL, name: FROM_NAME },
      template_id: templateId,
      tracking_settings: {
        click_tracking: { enable: false, enable_text: false },
        open_tracking: { enable: false },
        subscription_tracking: sendgridUnsubscribeTracking(unsubscribeUrl),
      },
    }
    : {
      headers: {
        "List-Unsubscribe": `<${unsubscribeUrl}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
      personalizations: [{
        to: [{ email }],
        subject: "Tu cuenta AS Noticias está lista",
      }],
      from: { email: FROM_EMAIL, name: FROM_NAME },
      content: [
        {
          type: "text/html",
          value: readerWelcomeHtml(displayName, unsubscribeUrl),
        },
        {
          type: "text/plain",
          value: `Tu cuenta AS Noticias está lista. Entra en ${SITE_URL}/conta\n\nGestionar correos: ${unsubscribeUrl}`,
        },
      ],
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
  return true;
}

function getClientIp(req: Request) {
  return (
    req.headers.get("cf-connecting-ip")
    || req.headers.get("x-real-ip")
    || req.headers.get("x-forwarded-for")?.split(",")[0]
    || ""
  ).trim().slice(0, 80);
}

async function enforceSignupRateLimit(
  supabase: ReturnType<typeof createClient>,
  req: Request,
  email: string,
) {
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const salt = Deno.env.get("RATE_LIMIT_SALT") || Deno.env.get("EDITORIAL_OTP_SECRET") || "ASNoticias-reader-signup";
  const clientIp = getClientIp(req);
  const ipHash = clientIp ? await sha256(`${clientIp}:${salt}`) : null;

  const [{ count: emailAttempts }, { count: ipAttempts }] = await Promise.all([
    supabase
      .from("reader_signup_attempts")
      .select("id", { count: "exact", head: true })
      .eq("email", email)
      .gte("created_at", oneHourAgo),
    ipHash
      ? supabase
        .from("reader_signup_attempts")
        .select("id", { count: "exact", head: true })
        .eq("ip_hash", ipHash)
        .gte("created_at", oneHourAgo)
      : Promise.resolve({ count: 0 }),
  ]);

  if ((emailAttempts || 0) >= 3 || (ipAttempts || 0) >= 20) {
    return { allowed: false, ipHash };
  }

  await supabase.from("reader_signup_attempts").insert({ email, ip_hash: ipHash, success: false });
  return { allowed: true, ipHash };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ success: false, error: "Método no permitido" }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    if (String(body.company_alt || "").trim()) return json({ success: true });

    const displayName = cleanText(body.name || body.display_name, 100);
    const email = normalizeEmail(body.email);
    const password = String(body.password || "");
    const phoneCountryCode = cleanText(body.phone_country_code, 12);
    const phoneCountryName = cleanText(body.phone_country_name, 80);
    const phoneCountryIso = cleanText(body.phone_country_iso, 4).toUpperCase();
    const phoneAreaCode = onlyDigits(body.phone_area_code, 8);
    const phoneNumber = onlyDigits(body.phone_number, 20);
    const avatarUrl = cleanImageUrl(body.avatar_url || body.picture || body.photo_url);

    if (!displayName) return json({ success: false, error: "Nombre obligatorio" }, 400);
    if (!isValidEmail(email)) return json({ success: false, error: "Email no válido" }, 400);
    if (password.length < 8) return json({ success: false, error: "La contraseña debe tener al menos 8 caracteres" }, 400);
    if (!phoneCountryCode || phoneNumber.length < 8) return json({ success: false, error: "Teléfono obligatorio" }, 400);

    const { firstName, lastName } = splitName(displayName);
    const baseSlug = publicSlug(email.split("@")[0] || displayName);
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const rateLimit = await enforceSignupRateLimit(supabase, req, email);
    if (!rateLimit.allowed) {
      return json({ success: false, error: "Demasiados intentos. Inténtalo de nuevo dentro de unos minutos." }, 429);
    }

    const { data: created, error: createError } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        display_name: displayName,
        first_name: firstName,
        last_name: lastName,
        avatar_url: avatarUrl,
        role: "reader",
        account_role: "reader",
        account_kind: "reader",
        phone_country_code: phoneCountryCode,
        phone_country_iso: phoneCountryIso,
        phone_number: phoneNumber,
      },
    });

    if (createError || !created.user) {
      if (looksLikeExistingUser(createError)) {
        return json({ success: false, error: "Esta cuenta ya existe. Entra con email y contraseña." }, 409);
      }
      throw createError || new Error("Usuario no creado");
    }

    let resolvedSlug = baseSlug;
    for (let index = 1; index <= 50; index += 1) {
      const candidate = index === 1 ? baseSlug : `${baseSlug}-${index}`;
      const [{ data: readerMatch }, { data: editorialMatch }, userMatchResult] = await Promise.all([
        supabase.from("reader_profiles").select("id").eq("slug", candidate).neq("id", created.user.id).maybeSingle(),
        supabase.from("editorial_profiles").select("id").eq("slug", candidate).neq("id", created.user.id).maybeSingle(),
        supabase.from("users").select("uid").eq("username", candidate).maybeSingle(),
      ]);
      const userMatch = userMatchResult.error && isMissingColumn(userMatchResult.error) ? null : userMatchResult.data;
      if (!readerMatch && !editorialMatch && !userMatch) {
        resolvedSlug = candidate;
        break;
      }
    }

    let appUserUid: string | null = null;
    const existingAppUser = await supabase
      .from("users")
      .select("uid, supabase_auth_id")
      .eq("email", email)
      .maybeSingle();

    if (existingAppUser.error && !isMissingColumn(existingAppUser.error)) throw existingAppUser.error;

    if (existingAppUser.data?.uid) {
      appUserUid = String(existingAppUser.data.uid);
      const { error: updateAppUserError } = await supabase
        .from("users")
        .update({
          name: displayName,
          username: resolvedSlug,
          avatar_url: avatarUrl,
          role: "user",
          supabase_auth_id: created.user.id,
        })
        .eq("uid", appUserUid);
      if (updateAppUserError) throw updateAppUserError;
    } else {
      appUserUid = crypto.randomUUID();
      const { error: insertAppUserError } = await supabase
        .from("users")
        .insert({
          uid: appUserUid,
          email,
          name: displayName,
          username: resolvedSlug,
          avatar_url: avatarUrl,
          role: "user",
          supabase_auth_id: created.user.id,
        });
      if (insertAppUserError) throw insertAppUserError;
    }

    await supabase.auth.admin.updateUserById(created.user.id, {
      app_metadata: {
        app_uid: appUserUid,
        formi_role: "user",
        portal_role: "user",
      },
      user_metadata: {
        display_name: displayName,
        name: displayName,
        avatar_url: avatarUrl,
        first_name: firstName,
        last_name: lastName,
        role: "reader",
        account_role: "reader",
        account_kind: "reader",
        phone_country_code: phoneCountryCode,
        phone_country_iso: phoneCountryIso,
        phone_number: phoneNumber,
      },
    });

    const profilePayload = {
      id: created.user.id,
      email,
      display_name: displayName,
      avatar_url: avatarUrl,
      first_name: firstName,
      last_name: lastName || null,
      phone_country_code: phoneCountryCode,
      phone_country_name: phoneCountryName || null,
      phone_country_iso: phoneCountryIso || null,
      phone_area_code: phoneAreaCode || null,
      phone_number: phoneNumber,
      slug: resolvedSlug,
    };

    const { error: profileError } = await supabase
      .from("reader_profiles")
      .upsert(profilePayload, { onConflict: "id" });

    if (profileError) {
      const legacyProfilePayload: Record<string, unknown> = { ...profilePayload };
      delete legacyProfilePayload.phone_country_iso;
      delete legacyProfilePayload.slug;
      const { error: legacyProfileError } = await supabase
        .from("reader_profiles")
        .upsert(legacyProfilePayload, { onConflict: "id" });
      if (legacyProfileError) throw legacyProfileError;
    }

    await supabase
      .from("reader_signup_attempts")
      .update({ success: true })
      .eq("email", email)
      .eq("success", false)
      .gte("created_at", new Date(Date.now() - 5 * 60 * 1000).toISOString());

    let welcomeEmailSent = false;
    try {
      welcomeEmailSent = await sendReaderWelcomeEmail(email, displayName);
    } catch (emailError) {
      console.error("reader welcome email error", emailError);
    }

    return json({ success: true, welcomeEmailSent });
  } catch (error) {
    console.error("create-reader-account error", error);
    return json({ success: false, error: "No se pudo crear la cuenta ahora" }, 500);
  }
});
