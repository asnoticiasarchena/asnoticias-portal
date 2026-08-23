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
  if (req.method !== "POST") return json({ success: false, error: "Method not allowed" }, 405);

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

    if (!displayName) return json({ success: false, error: "Nome obrigatório" }, 400);
    if (!isValidEmail(email)) return json({ success: false, error: "Email inválido" }, 400);
    if (password.length < 8) return json({ success: false, error: "A senha deve ter pelo menos 8 caracteres" }, 400);
    if (!phoneCountryCode || phoneNumber.length < 8) return json({ success: false, error: "Telefone obrigatório" }, 400);

    const { firstName, lastName } = splitName(displayName);
    const baseSlug = publicSlug(email.split("@")[0] || displayName);
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const rateLimit = await enforceSignupRateLimit(supabase, req, email);
    if (!rateLimit.allowed) {
      return json({ success: false, error: "Muitas tentativas. Tente novamente em alguns minutos." }, 429);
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
        return json({ success: false, error: "Essa conta já existe. Entre com email e senha." }, 409);
      }
      throw createError || new Error("Usuário não criado");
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
      appUserUid = randomId(10);
      const { error: insertAppUserError } = await supabase
        .from("users")
        .insert({
          uid: appUserUid,
          open_id: `portal_${created.user.id}`.slice(0, 64),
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

    return json({ success: true });
  } catch (error) {
    console.error("create-reader-account error", error);
    return json({ success: false, error: "Não foi possível criar a conta agora" }, 500);
  }
});
