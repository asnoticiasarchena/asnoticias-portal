import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type EditorialRole = "partner" | "editor" | "admin";
type FormiRole = "creative_partner" | "editor" | "admin";

const roleLabels: Record<EditorialRole, string> = {
  partner: "colaborador editorial",
  editor: "editor",
  admin: "administrador AS Noticias",
};

const accessLinkTrackingDisabled = {
  tracking_settings: {
    click_tracking: { enable: false, enable_text: false },
    open_tracking: { enable: false },
    subscription_tracking: { enable: false },
  },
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

function forcePortalRedirect(actionLink: string) {
  try {
    const url = new URL(actionLink);
    url.searchParams.set("redirect_to", accessRedirectUrl());
    return url.toString();
  } catch {
    return actionLink;
  }
}

function normalizeEmail(value: unknown) {
  return String(value || "").trim().toLowerCase();
}

function normalizeName(value: unknown) {
  return String(value || "").trim().replace(/\s+/g, " ").slice(0, 120);
}

function normalizeRole(value: unknown): EditorialRole {
  return value === "admin" || value === "editor" || value === "partner" ? value : "partner";
}

function formiRoleForInvite(role: EditorialRole): FormiRole {
  if (role === "admin") return "admin";
  if (role === "editor") return "editor";
  return "creative_partner";
}

function randomId(length: number) {
  const bytes = new Uint8Array(Math.ceil(length * 0.75) + 2);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "")
    .slice(0, length);
}

function jobTitleForRole(role: EditorialRole) {
  if (role === "admin") return "Administrador AS Noticias";
  if (role === "editor") return "Editor AS Noticias";
  return "Colaborador AS Noticias";
}

function inviteEyebrowForRole(role: EditorialRole) {
  if (role === "admin") return "Acceso AS Noticias";
  if (role === "editor") return "Equipo editorial";
  return "Colaboración editorial";
}

function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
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

async function findUserByEmail(supabase: ReturnType<typeof createClient>, email: string) {
  let page = 1;
  while (page <= 20) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const found = data.users.find((user) => user.email?.toLowerCase() === email);
    if (found) return found;
    if (data.users.length < 1000) break;
    page += 1;
  }
  return null;
}

async function findFormiUser(service: ReturnType<typeof createClient>, authId: string, email: string) {
  const byAuth = await service
    .from("users")
    .select("uid, role")
    .eq("supabase_auth_id", authId)
    .maybeSingle();
  if (byAuth.error) throw byAuth.error;
  if (byAuth.data) return byAuth.data as { uid: string; role: string };

  const byEmail = await service
    .from("users")
    .select("uid, role")
    .eq("email", email)
    .maybeSingle();
  if (byEmail.error) throw byEmail.error;
  return byEmail.data as { uid: string; role: string } | null;
}

async function ensureFormiUser(
  service: ReturnType<typeof createClient>,
  authId: string,
  email: string,
  name: string,
  role: EditorialRole,
) {
  const formiRole = formiRoleForInvite(role);
  const existing = await findFormiUser(service, authId, email);
  if (existing?.uid) {
    const { error } = await service
      .from("users")
      .update({
        name,
        role: formiRole,
        supabase_auth_id: authId,
        updated_at: new Date().toISOString(),
      })
      .eq("uid", existing.uid);
    if (error) throw error;
    return existing.uid;
  }

  const { data, error } = await service
    .from("users")
    .insert({
      uid: randomId(10),
      open_id: `portal_${randomId(16)}`,
      email,
      name,
      role: formiRole,
      login_method: "portal_invite",
      supabase_auth_id: authId,
      onboarding_completed: true,
    })
    .select("uid")
    .single();
  if (error) throw error;
  return data.uid as string;
}

function isMissingInviteColumn(error: unknown) {
  const text = `${(error as { code?: string; message?: string; details?: string })?.code || ""} ${(error as { code?: string; message?: string; details?: string })?.message || ""} ${(error as { code?: string; message?: string; details?: string })?.details || ""}`.toLowerCase();
  return text.includes("invite_accepted_at") || text.includes("invited_at") || text.includes("column");
}

async function findExistingEditorialProfile(service: ReturnType<typeof createClient>, email: string) {
  const fullResult = await service
    .from("editorial_profiles")
    .select("id, invite_accepted_at")
    .eq("email", email)
    .maybeSingle();

  if (!fullResult.error) return {
    data: fullResult.data as { id: string; invite_accepted_at?: string | null } | null,
    supportsInviteStatus: true,
  };

  if (!isMissingInviteColumn(fullResult.error)) throw fullResult.error;

  const baseResult = await service
    .from("editorial_profiles")
    .select("id")
    .eq("email", email)
    .maybeSingle();
  if (baseResult.error) throw baseResult.error;

  return {
    data: baseResult.data as { id: string; invite_accepted_at?: string | null } | null,
    supportsInviteStatus: false,
  };
}

async function upsertEditorialProfile(
  service: ReturnType<typeof createClient>,
  payload: Record<string, unknown>,
  supportsInviteStatus: boolean,
) {
  const basePayload = { ...payload };
  delete basePayload.invited_at;
  delete basePayload.invite_accepted_at;

  const { error } = await service
    .from("editorial_profiles")
    .upsert(supportsInviteStatus ? payload : basePayload, { onConflict: "id" });

  if (!error) return;
  if (!supportsInviteStatus || !isMissingInviteColumn(error)) throw error;

  const retry = await service
    .from("editorial_profiles")
    .upsert(basePayload, { onConflict: "id" });
  if (retry.error) throw retry.error;
}

async function sendInviteEmail(email: string, name: string, accessUrl: string, role: EditorialRole) {
  const apiKey = Deno.env.get("SENDGRID_API_KEY");
  const fromEmail = Deno.env.get("SENDGRID_FROM_EMAIL") || "news@asnoticias.es";
  const templateId = Deno.env.get("SENDGRID_TEMPLATE_EDITORIAL_INVITE");
  if (!apiKey) throw new Error("SENDGRID_API_KEY no configurada");
  if (!templateId) throw new Error("SENDGRID_TEMPLATE_EDITORIAL_INVITE no configurado");

  const roleLabel = roleLabels[role];
  const firstName = name.split(" ")[0] || name || "colaborador";
  const accessDescription = role === "admin"
    ? "Después podrás acceder a AS Noticias, publicar contenidos y gestionar el equipo."
    : role === "editor"
      ? "Después podrás escribir, publicar y aprobar contenidos en AS Noticias."
    : "Después podrás escribir noticias, seguir el estado de los envíos y mandar contenidos para aprobación.";
  const thirdStep = role === "admin"
    ? "3. Publica contenidos y gestiona la operación de AS Noticias."
    : role === "editor"
      ? "3. Publica y aprueba contenidos desde el panel editorial."
    : "3. Escribe tus noticias y envíalas para aprobación.";
  const dynamicData = {
    subject: role === "admin" ? "Tu acceso a AS Noticias" : "Tu invitación para colaborar en AS Noticias",
    preheader: "Crea tu contraseña para acceder a AS Noticias.",
    eyebrow: inviteEyebrowForRole(role),
    title: "Bienvenido a AS Noticias",
    intro: `Hola, ${firstName}. Tu acceso como ${roleLabel} en AS Noticias ha sido creado.`,
    body: `Usa el botón de abajo para crear tu contraseña. ${accessDescription}`,
    button_label: "Crear mi acceso",
    access_url: accessUrl,
    note: "Por seguridad, este enlace caduca en poco tiempo. Si vence, un administrador puede reenviar la invitación desde el panel.",
    first_name: firstName,
    site_url: siteUrl(),
    role_label: roleLabel,
    third_step: thirdStep,
  };

  const response = await fetch("https://api.sendgrid.com/v3/mail/send", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      personalizations: [{
        to: [{ email, name }],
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
    const authHeader = req.headers.get("Authorization") || "";
    const body = await req.json().catch(() => ({}));
    const email = normalizeEmail(body.email);
    const name = normalizeName(body.name);
    const role = normalizeRole(body.role);

    if (!isValidEmail(email)) return json({ success: false, error: "Email no válido" }, 400);
    if (name.length < 2) return json({ success: false, error: "Nombre obligatorio" }, 400);

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const service = createClient(supabaseUrl, serviceKey);

    const { data: authData, error: authError } = await callerClient.auth.getUser();
    if (authError || !authData.user) return json({ success: false, error: "No autorizado" }, 401);

    const callerEmail = normalizeEmail(authData.user.email);
    const callerFormiUser = await findFormiUser(service, authData.user.id, callerEmail);
    if (callerFormiUser?.role !== "admin") {
      return json({ success: false, error: "Apenas administradores do AS Noticias podem convidar." }, 403);
    }

    const existingProfileResult = await findExistingEditorialProfile(service, email);
    const existingProfile = existingProfileResult.data;

    let invitedUser = await findUserByEmail(service, email);
    if ((existingProfileResult.supportsInviteStatus && existingProfile?.invite_accepted_at) || invitedUser?.last_sign_in_at) {
      return json({ success: false, error: "Esse acesso já foi ativado." }, 409);
    }

    if (!invitedUser) {
      const { data: created, error: createError } = await service.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: { display_name: name, editorial_role: role, formi_role: formiRoleForInvite(role) },
      });
      if (createError) throw createError;
      invitedUser = created.user;
    } else {
      await service.auth.admin.updateUserById(invitedUser.id, {
        email_confirm: true,
        user_metadata: { ...invitedUser.user_metadata, display_name: name, editorial_role: role, formi_role: formiRoleForInvite(role) },
      });
    }

    await ensureFormiUser(service, invitedUser.id, email, name, role);

    const invitedAt = new Date().toISOString();
    const baseSlug = slugify(name);
    let slug = baseSlug;
    let suffix = 2;
    while (true) {
      const { data: existing } = await service
        .from("editorial_profiles")
        .select("id")
        .eq("slug", slug)
        .neq("id", invitedUser.id)
        .maybeSingle();
      if (!existing) break;
      slug = `${baseSlug}-${suffix}`;
      suffix += 1;
    }

    await upsertEditorialProfile(service, {
      id: invitedUser.id,
      email,
      display_name: name,
      role,
      active: true,
      slug,
      job_title: jobTitleForRole(role),
      invited_at: invitedAt,
      invite_accepted_at: existingProfile?.invite_accepted_at || null,
    }, existingProfileResult.supportsInviteStatus);

    const { data: linkData, error: linkError } = await service.auth.admin.generateLink({
      type: "recovery",
      email,
      options: { redirectTo: accessRedirectUrl() },
    });
    if (linkError) throw linkError;
    const actionLink = linkData.properties?.action_link ? forcePortalRedirect(linkData.properties.action_link) : "";
    if (!actionLink) throw new Error("Falta el enlace de acceso");

    await sendInviteEmail(email, name, actionLink, role);

    return json({
      success: true,
      user_id: invitedUser.id,
      role,
    });
  } catch (error) {
    console.error("invite-editorial-user error", error);
    return json({ success: false, error: "No se pudo enviar la invitación editorial" }, 500);
  }
});
