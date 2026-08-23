import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type EditorialRole = "partner" | "admin";
type FormiRole = "creative_partner" | "admin";

const roleLabels: Record<EditorialRole, string> = {
  partner: "parceiro criativo",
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

function normalizeEmail(value: unknown) {
  return String(value || "").trim().toLowerCase();
}

function normalizeName(value: unknown) {
  return String(value || "").trim().replace(/\s+/g, " ").slice(0, 120);
}

function normalizeRole(value: unknown): EditorialRole {
  return value === "admin" || value === "partner" ? value : "partner";
}

function formiRoleForInvite(role: EditorialRole): FormiRole {
  if (role === "admin") return "admin";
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
  return "Colaborador AS Noticias";
}

function inviteEyebrowForRole(role: EditorialRole) {
  if (role === "admin") return "Acesso AS Noticias";
  return "Parceiro criativo";
}

function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

function escapeHtml(value: string) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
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
  if (!apiKey) throw new Error("SENDGRID_API_KEY ausente");

  const roleLabel = roleLabels[role];
  const firstName = name.split(" ")[0] || name || "parceiro";
  const accessDescription = role === "admin"
    ? "Depois disso, você poderá acessar o AS Noticias, publicar conteúdos e gerenciar a equipe."
    : "Depois disso, você poderá escrever notícias, acompanhar o status dos envios e mandar conteúdos para aprovação.";
  const thirdStep = role === "admin"
    ? "3. Publique conteúdos e gerencie a operação do AS Noticias."
    : "3. Escreva suas notícias e envie para aprovação.";
  const dynamicData = {
    subject: role === "admin" ? "Seu acesso ao AS Noticias" : "Seu convite para colaborar no AS Noticias",
    preheader: "Crie sua senha para acessar o AS Noticias.",
    eyebrow: inviteEyebrowForRole(role),
    title: "Bem-vindo ao AS Noticias",
    intro: `Olá, ${firstName}. Seu acesso de ${roleLabel} ao AS Noticias foi criado.`,
    body: `Use o botão abaixo para criar sua senha. ${accessDescription}`,
    button_label: "Criar meu acesso",
    access_url: accessUrl,
    note: "Por segurança, este link expira em pouco tempo. Se ele vencer, um administrador pode reenviar o convite pelo painel.",
    first_name: firstName,
    site_url: siteUrl(),
    role_label: roleLabel,
    third_step: thirdStep,
  };

  const fallbackHtml = `
    <!doctype html>
    <html lang="es-ES">
      <body style="margin:0;background:#ffffff;color:#111111;font-family:Arial,Helvetica,sans-serif;">
        <div style="display:none;max-height:0;overflow:hidden;color:transparent">${escapeHtml(dynamicData.preheader)}</div>
        <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#ffffff;">
          <tr>
            <td align="center">
              <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="max-width:620px;background:#ffffff;">
                <tr>
                  <td style="padding:32px 24px 18px;border-bottom:1px solid #eeeeee;">
                    <div style="color:#087ea4;font-family:Arial,Helvetica,sans-serif;font-size:24px;font-weight:700;">AS Noticias</div>
                    <div style="color:#555555;font-size:12px;letter-spacing:.08em;text-transform:uppercase;margin-top:6px;">Marketing, branding, design, tecnologia e criatividade</div>
                  </td>
                </tr>
                <tr>
                  <td style="padding:30px 24px 34px;">
                    <p style="margin:0 0 12px;color:#777777;font-size:12px;font-weight:bold;letter-spacing:.08em;text-transform:uppercase">${escapeHtml(dynamicData.eyebrow)}</p>
                    <h1 style="margin:0 0 18px;font-family:Georgia,serif;font-size:30px;line-height:1.18;color:#111111;">${escapeHtml(dynamicData.title)}</h1>
                    <p style="font-size:16px;line-height:1.7;color:#333333;margin:0 0 16px;">${escapeHtml(dynamicData.intro)}</p>
                    <p style="font-size:16px;line-height:1.7;color:#333333;margin:0 0 18px;">${escapeHtml(dynamicData.body)}</p>
                    <div style="border:1px solid #eeeeee;padding:16px;margin:0 0 24px;">
                      <p style="margin:0 0 8px;font-size:13px;font-weight:bold;color:#111111;">Como funciona</p>
                      <p style="margin:0 0 8px;font-size:14px;line-height:1.6;color:#555555;">1. Clique no botão abaixo e crie sua senha.</p>
                      <p style="margin:0 0 8px;font-size:14px;line-height:1.6;color:#555555;">2. Entre pelo login do AS Noticias.</p>
                      <p style="margin:0;font-size:14px;line-height:1.6;color:#555555;">${escapeHtml(dynamicData.third_step)}</p>
                    </div>
                    <a href="${escapeHtml(accessUrl)}" style="display:inline-block;background:#087ea4;color:#ffffff;text-decoration:none;padding:12px 18px;font-weight:bold;border-radius:6px;">${escapeHtml(dynamicData.button_label)}</a>
                    <p style="font-size:13px;line-height:1.6;color:#777777;margin:22px 0 0;">${escapeHtml(dynamicData.note)}</p>
                  </td>
                </tr>
                <tr>
                  <td style="padding:18px 24px 34px;border-top:1px solid #eeeeee;color:#777777;font-size:12px;line-height:1.6;">
                    AS Noticias. Informação sobre Archena, Valle de Ricote y Murcia.
                    <br>
                    <a href="${siteUrl()}" style="color:#111111;text-decoration:underline">asnoticias.es</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
    </html>
  `;

  const send = async (body: unknown) => await fetch("https://api.sendgrid.com/v3/mail/send", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  const fallbackPayload = {
    personalizations: [{ to: [{ email, name }] }],
    from: { email: fromEmail, name: "AS Noticias" },
    subject: dynamicData.subject,
    content: [{ type: "text/html", value: fallbackHtml }],
    ...accessLinkTrackingDisabled,
  };

  const templatePayload = templateId ? {
    personalizations: [{
      to: [{ email, name }],
      dynamic_template_data: dynamicData,
    }],
    from: { email: fromEmail, name: "AS Noticias" },
    template_id: templateId,
    ...accessLinkTrackingDisabled,
  } : null;

  let response = templatePayload ? await send(templatePayload) : await send(fallbackPayload);
  if (!response.ok && templatePayload) {
    console.error(`SendGrid invite template failed ${response.status}: ${await response.text()}`);
    response = await send(fallbackPayload);
  }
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

    if (!isValidEmail(email)) return json({ success: false, error: "Email inválido" }, 400);
    if (name.length < 2) return json({ success: false, error: "Nome obrigatório" }, 400);

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const service = createClient(supabaseUrl, serviceKey);

    const { data: authData, error: authError } = await callerClient.auth.getUser();
    if (authError || !authData.user) return json({ success: false, error: "Não autorizado" }, 401);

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
      options: { redirectTo: `${siteUrl()}/login?modo=criar-senha` },
    });
    if (linkError) throw linkError;
    const actionLink = linkData.properties?.action_link;
    if (!actionLink) throw new Error("Link de acesso ausente");

    await sendInviteEmail(email, name, actionLink, role);

    return json({
      success: true,
      user_id: invitedUser.id,
      role,
    });
  } catch (error) {
    console.error("invite-editorial-user error", error);
    return json({ success: false, error: "Falha ao enviar convite editorial" }, 500);
  }
});
