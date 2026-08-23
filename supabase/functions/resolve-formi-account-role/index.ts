import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type PortalRole = "admin" | "partner" | "editor" | "reader";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function normalizeEmail(value: unknown) {
  return String(value || "").trim().toLowerCase();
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

function slugify(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90) || crypto.randomUUID().slice(0, 8);
}

const formiUserSelect = "uid, email, name, username, role, avatar_url, profession, bio, website_url, linkedin_url, instagram_url, x_url, youtube_url, public_email, supabase_auth_id";

function jobTitleForRole(role: PortalRole) {
  if (role === "admin") return "Admin AS Noticias";
  if (role === "partner") return "Colaborador AS Noticias";
  return null;
}

function isMissingColumn(error: unknown) {
  const candidate = error as { code?: string; message?: string; details?: string } | null;
  const text = `${candidate?.code || ""} ${candidate?.message || ""} ${candidate?.details || ""}`.toLowerCase();
  return text.includes("column") || text.includes("schema cache");
}

async function upsertPortalAccessMirror(
  service: ReturnType<typeof createClient>,
  payload: Record<string, unknown>,
) {
  const { error } = await service
    .from("editorial_profiles")
    .upsert(payload, { onConflict: "id" });
  if (!error) return;
  if (!isMissingColumn(error)) throw error;

  const fallbackPayload = { ...payload };
  delete fallbackPayload.invite_accepted_at;
  delete fallbackPayload.invited_at;
  const retry = await service
    .from("editorial_profiles")
    .upsert(fallbackPayload, { onConflict: "id" });
  if (retry.error) throw retry.error;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST" && req.method !== "GET") {
    return json({ success: false, error: "Método não permitido." }, 405);
  }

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

    const authUser = authData.user;
    const authEmail = normalizeEmail(authUser.email);

    let appUser: Record<string, unknown> | null = null;
    const byAuthId = await service
      .from("users")
      .select(formiUserSelect)
      .eq("supabase_auth_id", authUser.id)
      .maybeSingle();

    if (byAuthId.error && !isMissingColumn(byAuthId.error)) throw byAuthId.error;
    appUser = byAuthId.data as Record<string, unknown> | null;

    if (!appUser && authEmail) {
      const byEmail = await service
        .from("users")
        .select(formiUserSelect)
        .eq("email", authEmail)
        .maybeSingle();
      if (byEmail.error && !isMissingColumn(byEmail.error)) throw byEmail.error;
      appUser = byEmail.data as Record<string, unknown> | null;

      if (appUser?.uid && !appUser.supabase_auth_id) {
        await service
          .from("users")
          .update({ supabase_auth_id: authUser.id })
          .eq("uid", appUser.uid);
      }
    }

    const role = normalizeRole(appUser?.role || authUser.app_metadata?.formi_role || authUser.user_metadata?.formi_role);
    const displayName = String(
      appUser?.name
      || authUser.user_metadata?.display_name
      || authUser.user_metadata?.name
      || authEmail.split("@")[0]
      || "Perfil AS Noticias",
    ).trim();
    const email = normalizeEmail(appUser?.email || authEmail);
    const avatarUrl = String(appUser?.avatar_url || authUser.user_metadata?.avatar_url || "").trim() || null;
    const slug = String(appUser?.username || "").trim() || slugify(displayName || email);
    const jobTitle = String(appUser?.profession || "").trim() || jobTitleForRole(role);

    await service.auth.admin.updateUserById(authUser.id, {
      app_metadata: {
        ...(authUser.app_metadata || {}),
        app_uid: appUser?.uid || authUser.app_metadata?.app_uid || null,
        formi_role: String(appUser?.role || authUser.app_metadata?.formi_role || "user"),
        portal_role: String(appUser?.role || authUser.app_metadata?.portal_role || "user"),
      },
      user_metadata: {
        ...(authUser.user_metadata || {}),
        display_name: displayName,
        name: displayName,
        avatar_url: avatarUrl,
      },
    });

    if (role !== "reader") {
      await upsertPortalAccessMirror(
        service,
        {
          id: authUser.id,
          email,
          display_name: displayName,
          role,
          active: true,
          slug,
          avatar_url: avatarUrl,
          job_title: jobTitle,
          bio: appUser?.bio || null,
          website_url: appUser?.website_url || null,
          linkedin_url: appUser?.linkedin_url || null,
          instagram_url: appUser?.instagram_url || null,
          x_url: appUser?.x_url || null,
          youtube_url: appUser?.youtube_url || null,
          public_email: appUser?.public_email || null,
          invite_accepted_at: new Date().toISOString(),
        },
      );
    }

    return json({
      success: true,
      role,
      profile: {
        id: authUser.id,
        email,
        display_name: displayName,
        role,
        active: true,
        slug,
        avatar_url: avatarUrl,
        job_title: jobTitle,
        bio: appUser?.bio || null,
        website_url: appUser?.website_url || null,
        linkedin_url: appUser?.linkedin_url || null,
        instagram_url: appUser?.instagram_url || null,
        x_url: appUser?.x_url || null,
        youtube_url: appUser?.youtube_url || null,
        public_email: appUser?.public_email || null,
      },
    });
  } catch (error) {
    console.error("resolve-formi-account-role error", error);
    return json({ success: false, error: "Não foi possível carregar a conta AS Noticias." }, 500);
  }
});
