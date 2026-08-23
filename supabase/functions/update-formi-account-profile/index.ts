import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type PortalRole = "admin" | "partner" | "editor" | "reader";

const formiUserSelect = "uid, email, name, username, role, avatar_url, profession, bio, website_url, linkedin_url, instagram_url, x_url, youtube_url, public_email, supabase_auth_id";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function normalizeEmail(value: unknown) {
  return String(value || "").trim().toLowerCase();
}

function cleanText(value: unknown, limit: number) {
  return String(value || "").trim().replace(/\s+/g, " ").slice(0, limit);
}

function hasOwn(value: Record<string, unknown>, key: string) {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function cleanUrl(value: unknown) {
  const raw = String(value || "").trim().slice(0, 500);
  if (!raw) return null;
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw.replace(/^\/+/, "")}`;
}

function cleanOptionalEmail(value: unknown) {
  const email = normalizeEmail(value);
  if (!email) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 320 ? email : null;
}

function slugify(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64) || crypto.randomUUID().slice(0, 8);
}

function randomId(size = 10) {
  const alphabet = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const bytes = crypto.getRandomValues(new Uint8Array(size));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

function normalizeRole(value: unknown): PortalRole {
  const role = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_")
    .replace(/-/g, "_");

  if (role === "admin" || role === "administrator" || role === "owner" || role === "super_admin") return "admin";
  if (
    role === "creative_partner"
    || role === "parceiro_criativo"
    || role === "parceiro"
    || role === "partner"
    || role === "partner_editorial"
    || role === "parceiro_editorial"
  ) return "partner";
  return "reader";
}

function jobTitleForRole(role: PortalRole) {
  if (role === "admin") return "Administrador AS Noticias";
  if (role === "partner") return "Colaborador AS Noticias";
  return null;
}

function isMissingColumn(error: unknown) {
  const candidate = error as { code?: string; message?: string; details?: string } | null;
  const text = `${candidate?.code || ""} ${candidate?.message || ""} ${candidate?.details || ""}`.toLowerCase();
  return text.includes("column") || text.includes("schema cache");
}

async function resolveUniqueUsername(
  service: ReturnType<typeof createClient>,
  base: string,
  currentUid?: string | null,
) {
  const cleanBase = slugify(base);
  for (let suffix = 1; suffix <= 100; suffix += 1) {
    const candidate = suffix === 1 ? cleanBase : `${cleanBase.slice(0, 56)}-${suffix}`;
    let query = service.from("users").select("uid").eq("username", candidate).limit(1);
    if (currentUid) query = query.neq("uid", currentUid);
    const { data, error } = await query.maybeSingle();
    if (error && !isMissingColumn(error)) throw error;
    if (!data) return candidate;
  }
  return `${cleanBase.slice(0, 52)}-${randomId(6).toLowerCase()}`;
}

async function findFormiUser(
  service: ReturnType<typeof createClient>,
  authUser: { id: string; email?: string | null },
) {
  const byAuthId = await service
    .from("users")
    .select(formiUserSelect)
    .eq("supabase_auth_id", authUser.id)
    .maybeSingle();
  if (byAuthId.error && !isMissingColumn(byAuthId.error)) throw byAuthId.error;
  if (byAuthId.data) return byAuthId.data as Record<string, unknown>;

  const email = normalizeEmail(authUser.email);
  if (!email) return null;
  const byEmail = await service
    .from("users")
    .select(formiUserSelect)
    .eq("email", email)
    .maybeSingle();
  if (byEmail.error && !isMissingColumn(byEmail.error)) throw byEmail.error;
  return byEmail.data as Record<string, unknown> | null;
}

async function upsertPortalAccessMirror(
  service: ReturnType<typeof createClient>,
  payload: Record<string, unknown>,
) {
  const { error } = await service.from("editorial_profiles").upsert(payload, { onConflict: "id" });
  if (!error) return;
  if (!isMissingColumn(error)) throw error;

  const fallbackPayload = { ...payload };
  delete fallbackPayload.invite_accepted_at;
  delete fallbackPayload.invited_at;
  const retry = await service.from("editorial_profiles").upsert(fallbackPayload, { onConflict: "id" });
  if (retry.error) throw retry.error;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ success: false, error: "Método não permitido." }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const authHeader = req.headers.get("Authorization") || "";

    const caller = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const service = createClient(supabaseUrl, serviceKey);

    const { data: authData, error: authError } = await caller.auth.getUser();
    if (authError || !authData.user) return json({ success: false, error: "Não autorizado." }, 401);

    const body = await req.json().catch(() => ({}));
    const authUser = authData.user;
    const authEmail = normalizeEmail(authUser.email || body.email || authUser.user_metadata?.email);
    if (!authEmail) return json({ success: false, error: "Email da conta não disponível." }, 400);
    const currentUser = await findFormiUser(service, authUser);
    const isAuthSync = String(body.source || "").trim() === "auth_sync";

    const displayName = cleanText(
      body.display_name
      || body.name
      || currentUser?.name
      || authUser.user_metadata?.display_name
      || authUser.user_metadata?.name
      || authEmail.split("@")[0]
      || "Perfil AS Noticias",
      255,
    );
    const username = await resolveUniqueUsername(
      service,
      String(currentUser?.username || body.username || displayName || authEmail),
      currentUser?.uid ? String(currentUser.uid) : null,
    );
    const incomingAvatarUrl = String(body.avatar_url || authUser.user_metadata?.avatar_url || authUser.user_metadata?.picture || "").trim();
    const currentAvatarUrl = String(currentUser?.avatar_url || "").trim();
    const avatarUrl = (isAuthSync ? currentAvatarUrl || incomingAvatarUrl : incomingAvatarUrl || currentAvatarUrl) || null;
    const appRole = String(currentUser?.role || authUser.app_metadata?.formi_role || "user");
    const role = normalizeRole(appRole);
    const profilePayload = {
      name: displayName,
      username,
      avatar_url: avatarUrl,
      profession: hasOwn(body, "profession")
        ? cleanText(body.profession, 128) || null
        : cleanText(currentUser?.profession || "", 128) || null,
      bio: hasOwn(body, "bio")
        ? cleanText(body.bio, 300) || null
        : cleanText(currentUser?.bio || "", 300) || null,
      website_url: hasOwn(body, "website_url") ? cleanUrl(body.website_url) : cleanUrl(currentUser?.website_url),
      linkedin_url: hasOwn(body, "linkedin_url") ? cleanUrl(body.linkedin_url) : cleanUrl(currentUser?.linkedin_url),
      instagram_url: hasOwn(body, "instagram_url") ? cleanUrl(body.instagram_url) : cleanUrl(currentUser?.instagram_url),
      x_url: hasOwn(body, "x_url") ? cleanUrl(body.x_url) : cleanUrl(currentUser?.x_url),
      youtube_url: hasOwn(body, "youtube_url") ? cleanUrl(body.youtube_url) : cleanUrl(currentUser?.youtube_url),
      public_email: hasOwn(body, "public_email") ? cleanOptionalEmail(body.public_email) : cleanOptionalEmail(currentUser?.public_email),
      supabase_auth_id: authUser.id,
    };

    let appUser = currentUser;
    if (appUser?.uid) {
      const { data, error } = await service
        .from("users")
        .update(profilePayload)
        .eq("uid", appUser.uid)
        .select(formiUserSelect)
        .single();
      if (error) throw error;
      appUser = data as Record<string, unknown>;
    } else {
      const insertPayload = {
        uid: randomId(10),
        open_id: `portal_${authUser.id}`.slice(0, 64),
        email: authEmail,
        role: "user",
        ...profilePayload,
      };
      const { data, error } = await service
        .from("users")
        .insert(insertPayload)
        .select(formiUserSelect)
        .single();
      if (error) throw error;
      appUser = data as Record<string, unknown>;
    }

    await service.auth.admin.updateUserById(authUser.id, {
      app_metadata: {
        ...(authUser.app_metadata || {}),
        app_uid: appUser?.uid || authUser.app_metadata?.app_uid || null,
        formi_role: String(appUser?.role || "user"),
        portal_role: String(appUser?.role || "user"),
      },
      user_metadata: {
        ...(authUser.user_metadata || {}),
        display_name: displayName,
        name: displayName,
        avatar_url: avatarUrl,
      },
    });

    if (role !== "reader") {
      await upsertPortalAccessMirror(service, {
        id: authUser.id,
        email: normalizeEmail(appUser?.email || authEmail),
        display_name: displayName,
        role,
        active: true,
        slug: username,
        avatar_url: avatarUrl,
        job_title: profilePayload.profession || jobTitleForRole(role),
        bio: profilePayload.bio,
        website_url: profilePayload.website_url,
        linkedin_url: profilePayload.linkedin_url,
        instagram_url: profilePayload.instagram_url,
        x_url: profilePayload.x_url,
        youtube_url: profilePayload.youtube_url,
        public_email: profilePayload.public_email,
        invite_accepted_at: new Date().toISOString(),
      });
    }

    return json({
      success: true,
      role,
      profile: {
        id: authUser.id,
        email: normalizeEmail(appUser?.email || authEmail),
        display_name: displayName,
        role,
        active: true,
        slug: username,
        avatar_url: avatarUrl,
        job_title: profilePayload.profession || jobTitleForRole(role),
        bio: profilePayload.bio,
        website_url: profilePayload.website_url,
        linkedin_url: profilePayload.linkedin_url,
        instagram_url: profilePayload.instagram_url,
        x_url: profilePayload.x_url,
        youtube_url: profilePayload.youtube_url,
        public_email: profilePayload.public_email,
      },
    });
  } catch (error) {
    console.error("update-formi-account-profile error", error);
    return json({ success: false, error: "Não foi possível salvar o perfil AS Noticias." }, 500);
  }
});
