import { createClient } from '@supabase/supabase-js';
import { randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import { pgPoolConfig } from '../server/api/_database.js';
import { readEnv } from '../server/api/_env.js';

const supabaseUrl = readEnv('VITE_PUBLIC_SUPABASE_URL', 'SUPABASE_URL');
const supabaseServiceRoleKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
const supabaseReadKey = supabaseServiceRoleKey || readEnv('VITE_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY');
const databaseUrl = readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL');
const { Pool } = pg;

type PortalRole = 'admin' | 'partner' | 'editor' | 'reader';
type FormiRole = 'admin' | 'editor' | 'creative_partner' | 'investor' | 'user';

const formiRoleOrder: Record<FormiRole, number> = {
  admin: 0,
  editor: 1,
  creative_partner: 2,
  investor: 3,
  user: 4,
};

const formiAdminRoleValues = ['admin', 'administrator', 'owner', 'super_admin'];
const formiCreativePartnerRoleValues = ['creative_partner', 'parceiro_criativo', 'parceiro', 'partner', 'partner_editorial', 'parceiro_editorial'];
const formiEditorRoleValues = ['editor', 'editorial_editor', 'redactor', 'redator', 'periodista', 'jornalista', 'guest_editor', 'editor_convidado'];
const formiInvestorRoleValues = ['investor', 'investidor'];
const formiReaderRoleValues = ['collaborator', 'creative_director', 'user', 'reader', 'cliente', 'client', 'ondemand', 'on_demand', 'on_demand_user', 'customer', 'consumer'];
const formiEditorialTeamRoleValues: FormiRole[] = ['admin', 'editor', 'creative_partner'];
const formiInviteRoleValues: FormiRole[] = ['admin', 'editor', 'creative_partner', 'user'];
const editableCategoryValues = new Set([
  'politica',
  'esportes',
  'mercados',
  'economia',
  'empresas',
  'geopolitica',
  'sucesos',
  'cultura',
  'educacion',
  'tecnologia',
  'juegos',
]);
let cachedPool: InstanceType<typeof Pool> | null = null;

function normalizeRole(value: unknown) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/-/g, '_');
}

function mapPortalRole(value: unknown): PortalRole {
  const role = normalizeRole(value);
  if (formiAdminRoleValues.includes(role)) return 'admin';
  if (formiEditorRoleValues.includes(role)) return 'editor';
  if (formiCreativePartnerRoleValues.includes(role)) return 'partner';
  return 'reader';
}

function normalizeFormiRole(value: unknown): FormiRole {
  const role = normalizeRole(value);
  if (formiAdminRoleValues.includes(role)) return 'admin';
  if (formiEditorRoleValues.includes(role)) return 'editor';
  if (formiCreativePartnerRoleValues.includes(role)) return 'creative_partner';
  if (formiInvestorRoleValues.includes(role)) return 'investor';
  if (formiReaderRoleValues.includes(role)) return 'user';
  return 'user';
}

function formiAccessLabel(value: unknown) {
  const role = normalizeFormiRole(value);
  if (role === 'admin') return 'Administrador';
  if (role === 'editor') return 'Editor';
  if (role === 'creative_partner') return 'Parceiro';
  if (role === 'investor') return 'Leitor';
  return 'Leitor';
}

function portalJobTitle(value: unknown) {
  const role = normalizeFormiRole(value);
  if (role === 'admin') return 'Administrador';
  if (role === 'editor') return 'Editor';
  if (role === 'creative_partner') return 'Parceiro';
  if (role === 'investor') return 'Leitor';
  return 'Leitor';
}

function getBearerToken(request: { headers: Record<string, string | string[] | undefined> }) {
  const rawHeader = request.headers.authorization || request.headers.Authorization;
  const header = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  const match = String(header || '').match(/^Bearer\s+(.+)$/i);
  return match?.[1] || '';
}

function cleanText(value: unknown, fallback = '') {
  return String(value || fallback).replace(/\s+/g, ' ').trim();
}

function normalizeAllowedCategories(value: unknown) {
  const raw = Array.isArray(value) ? value : [];
  return raw
    .map((item) => cleanText(item).toLowerCase())
    .filter((item, index, arr) => editableCategoryValues.has(item) && arr.indexOf(item) === index);
}

function normalizeEditorialPermissions(body: Record<string, unknown>, formiRole: FormiRole) {
  if (formiRole === 'admin') {
    return { allowedCategories: [], requiresApproval: false, canPublishDirect: true };
  }
  const canPublishDirect = body.can_publish_direct === true;
  const requiresApproval = body.requires_approval !== false || !canPublishDirect;
  return {
    allowedCategories: normalizeAllowedCategories(body.allowed_categories),
    requiresApproval,
    canPublishDirect: canPublishDirect && !requiresApproval,
  };
}

function normalizeEmail(value: unknown) {
  return cleanText(value).toLowerCase();
}

function siteUrl() {
  return (readEnv('SITE_URL') || 'https://asnoticias.es').replace(/\/+$/, '');
}

function accessRedirectUrl() {
  return `${siteUrl()}/login?modo=crear-contrasena`;
}

function forcePortalRedirect(actionLink: string) {
  try {
    const url = new URL(actionLink);
    url.searchParams.set('redirect_to', accessRedirectUrl());
    return url.toString();
  } catch {
    return actionLink;
  }
}

function randomId(length: number) {
  return randomBytes(Math.ceil(length * 0.75) + 2).toString('base64url').slice(0, length);
}

async function findAuthUserByEmail(service, email: string) {
  let page = 1;
  while (page <= 20) {
    const { data, error } = await service.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const found = data.users.find((user) => user.email?.toLowerCase() === email);
    if (found) return found;
    if (data.users.length < 1000) break;
    page += 1;
  }
  return null;
}

function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

async function sendInviteEmail(email: string, name: string, accessUrl: string, role: FormiRole) {
  const apiKey = readEnv('SENDGRID_API_KEY');
  const templateId = readEnv('SENDGRID_TEMPLATE_EDITORIAL_INVITE');
  if (!apiKey) throw new Error('SENDGRID_API_KEY no configurada');
  if (!templateId) throw new Error('SENDGRID_TEMPLATE_EDITORIAL_INVITE no configurado');

  const firstName = name.split(' ')[0] || name || 'parceiro';
  const roleLabel = formiAccessLabel(role).toLowerCase();
  const dynamicData = {
    subject: role === 'admin' ? 'Tu acceso a AS Noticias' : 'Tu invitación de acceso a AS Noticias',
    preheader: 'Crea tu contraseña para acceder a AS Noticias.',
    eyebrow: role === 'admin' ? 'Acceso AS Noticias' : 'Colaboración editorial',
    title: 'Bienvenido a AS Noticias',
    intro: `Hola, ${firstName}. Tu acceso como ${roleLabel} en AS Noticias ha sido creado.`,
    body: role === 'admin'
      ? 'Usa el botón de abajo para crear tu contraseña. Después podrás acceder a AS Noticias, publicar contenidos y gestionar el equipo.'
      : 'Usa el botón de abajo para crear tu contraseña. Después podrás escribir noticias, seguir el estado de los envíos y mandar contenidos para aprobación.',
    button_label: 'Crear mi acceso',
    access_url: accessUrl,
    note: 'Por seguridad, este enlace caduca en poco tiempo. Si vence, un administrador puede reenviar la invitación desde el panel.',
    first_name: firstName,
    site_url: siteUrl(),
    role_label: roleLabel,
    third_step: role === 'admin'
      ? '3. Publica contenidos y gestiona la operación de AS Noticias.'
      : role === 'creative_partner'
        ? '3. Escribe tus noticias y envíalas para aprobación.'
        : '3. Entra en tu cuenta para gestionar perfil, seguridad y notificaciones.',
  };

  const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      personalizations: [{ to: [{ email, name }], dynamic_template_data: dynamicData }],
      from: { email: readEnv('SENDGRID_FROM_EMAIL') || 'news@asnoticias.es', name: 'AS Noticias' },
      template_id: templateId,
      tracking_settings: {
        click_tracking: { enable: false, enable_text: false },
        open_tracking: { enable: false },
        subscription_tracking: { enable: false },
      },
    }),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`SendGrid falló: ${response.status} ${text}`);
  }

  return true;
}

function normalizeAction(value: unknown) {
  const action = String(value || '').trim();
  return action === 'update_role' || action === 'revoke_access' || action === 'restore_access' || action === 'delete_account'
    ? action
    : null;
}

async function getAuthUser(request) {
  if (!supabaseUrl || !supabaseReadKey) {
    return { errorStatus: 503, error: 'Falta la configuración de autenticación.' };
  }

  const token = getBearerToken(request);
  if (!token) return { errorStatus: 401, error: 'Sesión ausente.' };

  const authClient = createClient(supabaseUrl, supabaseReadKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await authClient.auth.getUser(token);
  if (error || !data.user) return { errorStatus: 401, error: 'Sesión no válida.' };
  return { authUser: data.user };
}

function serviceClient() {
  if (!supabaseUrl || !supabaseServiceRoleKey) return null;
  return createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function dbPool() {
  if (!databaseUrl) return null;
  if (!cachedPool) {
    cachedPool = new Pool({
      ...pgPoolConfig(databaseUrl),
      max: 2,
      idleTimeoutMillis: 5000,
      connectionTimeoutMillis: 10000,
      allowExitOnIdle: true,
    });
  }
  return cachedPool;
}

async function findFormiUser(service, authUser) {
  const email = String(authUser.email || '').toLowerCase();
  const pool = dbPool();
  if (pool) {
    try {
      const { rows } = await pool.query(
        `
        select uid, email, name, username, role::text as role, avatar_url, profession, supabase_auth_id
        from public.users
        where supabase_auth_id = $1
          or lower(email) = lower($2)
        order by case when supabase_auth_id = $1 then 0 else 1 end
        limit 1
        `,
        [authUser.id, email],
      );
      if (rows[0]) return rows[0];
    } catch (error) {
      console.warn('formi-account-team users lookup fallback', error);
    }
  }

  const { data, error } = await service
    .from('users')
    .select('uid, email, name, username, role, avatar_url, profession, supabase_auth_id')
    .or(`supabase_auth_id.eq.${authUser.id},email.eq.${email}`)
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

async function listTeamMembers(service) {
  const pool = dbPool();
  if (pool) {
    try {
      const [usersResult, invitesResult] = await Promise.all([
        pool.query(
          `
          select
            app_user.uid,
            app_user.email,
            app_user.name,
            coalesce(profile.slug, app_user.username) as username,
            app_user.role::text as role,
            coalesce(profile.avatar_url, app_user.avatar_url) as avatar_url,
            coalesce(profile.job_title, app_user.profession) as profession,
            app_user.supabase_auth_id,
            profile.invited_at,
            profile.invite_accepted_at,
            profile.allowed_categories,
            profile.requires_approval,
            profile.can_publish_direct
          from public.users app_user
          left join public.editorial_profiles profile
            on profile.id::text = app_user.supabase_auth_id
            or lower(profile.email) = lower(app_user.email)
          where app_user.role::text = any($1::text[])
          order by array_position($1::text[], app_user.role::text), app_user.name nulls last, app_user.email
          `,
          [formiEditorialTeamRoleValues],
        ),
        pool.query(
          `
          select id, email, display_name, role::text as role, active, slug, avatar_url, invited_at, invite_accepted_at, allowed_categories, requires_approval, can_publish_direct
          from public.editorial_profiles
          where active = true
             or invite_accepted_at is null
          order by invited_at desc nulls last, display_name
          `,
        ),
      ]);

      const existingEmails = new Set(usersResult.rows.map((user) => cleanText(user.email).toLowerCase()).filter(Boolean));
      return [
        ...usersResult.rows.map(memberFromFormiUser),
        ...invitesResult.rows
          .filter((profile) => mapPortalRole(profile.role) !== 'reader')
          .filter((profile) => !existingEmails.has(cleanText(profile.email).toLowerCase()))
          .map(memberFromPendingInvite),
      ].sort(sortMembers);
    } catch (error) {
      console.warn('formi-account-team pool list fallback', error);
    }
  }

  const [{ data: formiUsers, error: usersError }, { data: pendingInvites }] = await Promise.all([
    service
      .from('users')
      .select('uid, email, name, username, role, avatar_url, profession, supabase_auth_id')
      .in('role', formiEditorialTeamRoleValues)
      .order('role', { ascending: true })
      .order('name', { ascending: true }),
      service
      .from('editorial_profiles')
      .select('id, email, display_name, role, active, slug, avatar_url, invited_at, invite_accepted_at, allowed_categories, requires_approval, can_publish_direct')
      .or('active.eq.true,invite_accepted_at.is.null')
      .order('invited_at', { ascending: false }),
  ]);
  if (usersError) throw usersError;

  const inviteByEmail = new Map(
    (pendingInvites || [])
      .map((profile) => [cleanText(profile.email).toLowerCase(), profile])
      .filter(([email]) => Boolean(email)),
  );
  const existingEmails = new Set((formiUsers || []).map((user) => cleanText(user.email).toLowerCase()).filter(Boolean));
  return [
    ...(formiUsers || []).map((user) => {
      const invite = inviteByEmail.get(cleanText(user.email).toLowerCase()) as Record<string, unknown> | undefined;
      return memberFromFormiUser({
        ...user,
        username: invite?.slug || user.username,
        avatar_url: invite?.avatar_url || user.avatar_url,
        profession: invite?.job_title || user.profession,
        invited_at: invite?.invited_at || null,
        invite_accepted_at: invite?.invite_accepted_at || null,
        allowed_categories: invite?.allowed_categories || [],
        requires_approval: invite?.requires_approval,
        can_publish_direct: invite?.can_publish_direct,
      });
    }),
    ...((pendingInvites || [])
      .filter((profile) => mapPortalRole(profile.role) !== 'reader')
      .filter((profile) => !existingEmails.has(cleanText(profile.email).toLowerCase()))
      .map(memberFromPendingInvite)),
  ].sort(sortMembers);
}

function memberFromFormiUser(user) {
  const role = mapPortalRole(user.role);
  const displayName = cleanText(user.name, cleanText(user.email, 'Perfil AS Noticias'));
  const invitedAt = user.invited_at || null;
  const inviteAcceptedAt = user.invite_accepted_at || (invitedAt ? null : 'formi-user');
  return {
    id: cleanText(user.supabase_auth_id, cleanText(user.uid)),
    formi_user_uid: user.uid,
    formi_role: user.role,
    formi_role_label: inviteAcceptedAt ? formiAccessLabel(user.role) : `${formiAccessLabel(user.role)} · invitación pendiente`,
    email: cleanText(user.email),
    display_name: displayName,
    role,
    active: true,
    slug: cleanText(user.username) || null,
    avatar_url: cleanText(user.avatar_url) || null,
    job_title: cleanText(user.profession) || portalJobTitle(user.role),
    bio: null,
    website_url: null,
    linkedin_url: null,
    instagram_url: null,
    x_url: null,
    youtube_url: null,
    public_email: null,
    invited_at: invitedAt,
    invite_accepted_at: inviteAcceptedAt,
    allowed_categories: Array.isArray(user.allowed_categories) ? user.allowed_categories : [],
    requires_approval: role === 'admin' ? false : user.requires_approval !== false,
    can_publish_direct: role === 'admin' ? true : user.can_publish_direct === true,
    account_source: invitedAt ? 'invite' : 'portal',
  };
}

function memberFromPendingInvite(profile) {
  const formiRole = normalizeFormiRole(profile.role);
  return {
    id: cleanText(profile.id),
    formi_user_uid: null,
    formi_role: formiRole,
    formi_role_label: `${formiAccessLabel(formiRole)} · invitación pendiente`,
    email: cleanText(profile.email),
    display_name: cleanText(profile.display_name, cleanText(profile.email, 'Invitación')),
    role: mapPortalRole(profile.role),
    active: profile.active !== false,
    slug: cleanText(profile.slug) || null,
    avatar_url: cleanText(profile.avatar_url) || null,
    job_title: portalJobTitle(profile.role),
    bio: null,
    website_url: null,
    linkedin_url: null,
    instagram_url: null,
    x_url: null,
    youtube_url: null,
    public_email: null,
    invited_at: profile.invited_at || null,
    invite_accepted_at: profile.invite_accepted_at || null,
    allowed_categories: Array.isArray(profile.allowed_categories) ? profile.allowed_categories : [],
    requires_approval: mapPortalRole(profile.role) === 'admin' ? false : profile.requires_approval !== false,
    can_publish_direct: mapPortalRole(profile.role) === 'admin' ? true : profile.can_publish_direct === true,
    account_source: 'invite',
  };
}

function sortMembers(a, b) {
  const aRole = normalizeFormiRole(a.formi_role);
  const bRole = normalizeFormiRole(b.formi_role);
  const order = formiRoleOrder[aRole] - formiRoleOrder[bRole];
  if (order !== 0) return order;
  return cleanText(a.display_name || a.email).localeCompare(cleanText(b.display_name || b.email), 'es-ES', { sensitivity: 'base' });
}

async function upsertFormiUserForInvite(service, authId: string, email: string, name: string, role: FormiRole) {
  const { data: existing, error: existingError } = await service
    .from('users')
    .select('uid')
    .or(`supabase_auth_id.eq.${authId},email.eq.${email}`)
    .limit(1)
    .maybeSingle();
  if (existingError) throw existingError;

  if (existing?.uid) {
    const { error } = await service
      .from('users')
      .update({ name, role, supabase_auth_id: authId, updated_at: new Date().toISOString() })
      .eq('uid', existing.uid);
    if (error) throw error;
    return existing.uid;
  }

  const { data, error } = await service
    .from('users')
    .insert({
      uid: randomUUID(),
      email,
      name,
      role,
      supabase_auth_id: authId,
    })
    .select('uid')
    .single();
  if (error) throw error;
  return data.uid;
}

function slugifyProfile(value: string) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90) || randomId(8);
}

async function uniqueProfileSlug(service, baseValue: string, authId: string) {
  const baseSlug = slugifyProfile(baseValue);
  let slug = baseSlug;
  let suffix = 2;
  while (suffix <= 50) {
    const { data, error } = await service
      .from('editorial_profiles')
      .select('id')
      .eq('slug', slug)
      .neq('id', authId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return slug;
    slug = `${baseSlug}-${suffix}`;
    suffix += 1;
  }
  return `${baseSlug}-${randomId(6)}`;
}

async function ensureAdmin(service, authUser) {
  const caller = await findFormiUser(service, authUser);
  if (mapPortalRole(caller?.role) !== 'admin') {
    return { errorStatus: 403, error: 'Solo los administradores de AS Noticias pueden gestionar el equipo.' };
  }
  return { caller };
}

export default async function handler(request, response) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');

  const auth = await getAuthUser(request);
  if ('error' in auth) {
    response.status(auth.errorStatus).json({ members: [], error: auth.error });
    return;
  }

  const service = serviceClient();
  if (!service) {
    response.status(503).json({ members: [], error: 'Falta la configuración de servicio para el equipo.' });
    return;
  }

  try {
    const adminCheck = await ensureAdmin(service, auth.authUser);
    if ('error' in adminCheck) {
      response.status(adminCheck.errorStatus).json({ members: [], error: adminCheck.error });
      return;
    }

    if (request.method === 'GET') {
      response.status(200).json({ members: await listTeamMembers(service) });
      return;
    }

    if (request.method === 'POST') {
      const body = typeof request.body === 'object' ? request.body : JSON.parse(String(request.body || '{}'));
      const email = normalizeEmail(body.email);
      const name = cleanText(body.name, email.split('@')[0] || 'Perfil AS Noticias').slice(0, 160);
      const formiRole = normalizeFormiRole(body.formi_role || body.role);
      if (!isValidEmail(email)) {
        response.status(400).json({ error: 'Email no válido.' });
        return;
      }
      if (!formiInviteRoleValues.includes(formiRole)) {
        response.status(400).json({ error: 'La invitación solo acepta administrador, editor, parceiro o leitor.' });
        return;
      }
      const editorialPermissions = normalizeEditorialPermissions(body, formiRole);

      const authMetadata = {
        display_name: name,
        name,
        formi_role: formiRole,
        portal_role: mapPortalRole(formiRole),
      };
      if (!readEnv('SENDGRID_API_KEY')) {
        response.status(503).json({ error: 'Falta SendGrid en el entorno del portal.' });
        return;
      }

      const existingProfile = await service
        .from('editorial_profiles')
        .select('id, role, active, invite_accepted_at')
        .eq('email', email)
        .maybeSingle();
      if (existingProfile.error) throw existingProfile.error;

      if (
        existingProfile.data?.active
        && existingProfile.data?.invite_accepted_at
        && mapPortalRole(existingProfile.data.role) !== 'reader'
      ) {
        response.status(409).json({ error: 'Este usuario ya tiene acceso editorial activo.' });
        return;
      }

      let invitedUser = await findAuthUserByEmail(service, email);
      if (!invitedUser) {
        const { data: created, error: createError } = await service.auth.admin.createUser({
          email,
          email_confirm: true,
          user_metadata: authMetadata,
        });
        if (createError) throw createError;
        invitedUser = created.user;
      } else {
        const { error: updateAuthError } = await service.auth.admin.updateUserById(invitedUser.id, {
          email_confirm: true,
          user_metadata: { ...invitedUser.user_metadata, ...authMetadata },
        });
        if (updateAuthError) throw updateAuthError;
      }

      const authId = invitedUser?.id || '';
      if (!authId) {
        response.status(500).json({ error: 'No se pudo preparar el usuario invitado.' });
        return;
      }
      await upsertFormiUserForInvite(service, authId, email, name, formiRole);
      const slug = await uniqueProfileSlug(service, name || email.split('@')[0], authId);
      const { error: profileUpsertError } = await service.from('editorial_profiles').upsert({
        id: authId,
        email,
        display_name: name,
        role: mapPortalRole(formiRole),
        active: true,
        slug,
        job_title: portalJobTitle(formiRole),
        allowed_categories: editorialPermissions.allowedCategories,
        requires_approval: editorialPermissions.requiresApproval,
        can_publish_direct: editorialPermissions.canPublishDirect,
        invited_at: new Date().toISOString(),
        invite_accepted_at: existingProfile.data?.invite_accepted_at || null,
      }, { onConflict: 'id' });
      if (profileUpsertError) throw profileUpsertError;

      const { data: linkData, error: linkError } = await service.auth.admin.generateLink({
        type: 'recovery',
        email,
        options: { redirectTo: accessRedirectUrl() },
      });
      if (linkError) throw linkError;

      const actionLink = linkData.properties?.action_link ? forcePortalRedirect(linkData.properties.action_link) : '';
      if (!actionLink) {
        response.status(500).json({ error: 'No se pudo generar el enlace de acceso.' });
        return;
      }

      await sendInviteEmail(email, name, actionLink, formiRole);
      response.status(200).json({
        success: true,
        email_sent: true,
        invite_status: existingProfile.data?.invite_accepted_at ? 'accepted' : 'pending',
        role: mapPortalRole(formiRole),
        formi_role: formiRole,
      });
      return;
    }

    if (request.method === 'PATCH') {
      const body = typeof request.body === 'object' ? request.body : JSON.parse(String(request.body || '{}'));
      const action = normalizeAction(body.action);
      const targetUid = cleanText(body.formi_user_uid);
      const targetId = cleanText(body.user_id);
      if (!action) {
        response.status(400).json({ error: 'Acción no válida.' });
        return;
      }

      if (targetUid) {
        const { data: target, error: targetError } = await service
          .from('users')
          .select('uid, email, name, role, supabase_auth_id')
          .eq('uid', targetUid)
          .maybeSingle();
        if (targetError) throw targetError;
        if (!target) {
          response.status(404).json({ error: 'Usuario AS Noticias no encontrado.' });
          return;
        }
        if (mapPortalRole(target.role) === 'admin' && action !== 'restore_access') {
          const { count, error: countError } = await service
            .from('users')
            .select('uid', { count: 'exact', head: true })
            .eq('role', 'admin')
            .neq('uid', targetUid);
          if (countError) throw countError;
          if (!count) {
            response.status(400).json({ error: 'Mantén al menos un administrador AS Noticias activo.' });
            return;
          }
        }

        const nextRole = action === 'update_role'
        ? normalizeFormiRole(body.formi_role || body.role)
        : action === 'restore_access'
            ? 'editor'
            : 'user';
      if (action === 'update_role' && !formiInviteRoleValues.includes(nextRole)) {
          response.status(400).json({ error: 'El acceso solo acepta administrador, editor, parceiro o leitor.' });
          return;
        }
        const editorialPermissions = normalizeEditorialPermissions(body, nextRole);
        const { error } = await service.from('users').update({ role: nextRole, updated_at: new Date().toISOString() }).eq('uid', targetUid);
        if (error) throw error;
        if (target.supabase_auth_id) {
          const { error: profileError } = await service
            .from('editorial_profiles')
            .upsert({
              id: target.supabase_auth_id,
              email: target.email,
              display_name: target.name || target.email,
              role: mapPortalRole(nextRole),
              active: mapPortalRole(nextRole) !== 'reader',
              job_title: portalJobTitle(nextRole),
              allowed_categories: editorialPermissions.allowedCategories,
              requires_approval: editorialPermissions.requiresApproval,
              can_publish_direct: editorialPermissions.canPublishDirect,
            }, { onConflict: 'id' });
          if (profileError) throw profileError;
          await service.auth.admin.updateUserById(target.supabase_auth_id, {
            user_metadata: {
              display_name: target.name || target.email,
              formi_role: nextRole,
              portal_role: mapPortalRole(nextRole),
            },
          }).catch(() => null);
        }
        response.status(200).json({ success: true, role: mapPortalRole(nextRole), formi_role: nextRole });
        return;
      }

      if (targetId && (action === 'delete_account' || action === 'revoke_access')) {
        const { error } = await service.from('editorial_profiles').delete().eq('id', targetId);
        if (error) throw error;
        response.status(200).json({ success: true });
        return;
      }

      response.status(400).json({ error: 'Acceso no válido.' });
      return;
    }

    response.status(405).json({ error: 'Método no permitido.' });
  } catch (error) {
    console.error('formi-account-team error', error);
    const fallback = request.method === 'POST'
      ? 'No se pudo enviar la invitación ahora.'
      : request.method === 'PATCH'
        ? 'No se pudo actualizar este acceso ahora.'
        : 'No se pudo cargar el equipo.';
    response.status(500).json({ members: [], error: fallback });
  }
}
