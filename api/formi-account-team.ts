import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { pgPoolConfig } from './_database.js';
import { readEnv } from './_env.js';

const supabaseUrl = readEnv('VITE_PUBLIC_SUPABASE_URL', 'SUPABASE_URL');
const supabaseServiceRoleKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
const supabaseReadKey = supabaseServiceRoleKey || readEnv('VITE_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY');
const databaseUrl = readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL');
const { Pool } = pg;

type PortalRole = 'admin' | 'partner' | 'editor' | 'reader';
type FormiRole = 'admin' | 'creative_partner' | 'investor' | 'user';

const formiRoleOrder: Record<FormiRole, number> = {
  admin: 0,
  creative_partner: 1,
  investor: 2,
  user: 3,
};

const formiAdminRoleValues = ['admin', 'administrator', 'owner', 'super_admin'];
const formiCreativePartnerRoleValues = ['creative_partner', 'parceiro_criativo', 'parceiro', 'partner', 'partner_editorial', 'parceiro_editorial'];
const formiInvestorRoleValues = ['investor', 'investidor'];
const formiReaderRoleValues = ['collaborator', 'creative_director', 'editor', 'editor_convidado', 'guest_editor', 'redator', 'user', 'reader', 'cliente', 'client', 'ondemand', 'on_demand', 'on_demand_user', 'customer', 'consumer'];
const formiEditorialTeamRoleValues: FormiRole[] = ['admin', 'creative_partner'];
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
  if (formiCreativePartnerRoleValues.includes(role)) return 'partner';
  return 'reader';
}

function normalizeFormiRole(value: unknown): FormiRole {
  const role = normalizeRole(value);
  if (formiAdminRoleValues.includes(role)) return 'admin';
  if (formiCreativePartnerRoleValues.includes(role)) return 'creative_partner';
  if (formiInvestorRoleValues.includes(role)) return 'investor';
  if (formiReaderRoleValues.includes(role)) return 'user';
  return 'user';
}

function formiAccessLabel(value: unknown) {
  const role = normalizeFormiRole(value);
  if (role === 'admin') return 'Administrador AS Noticias';
  if (role === 'creative_partner') return 'Parceiro criativo';
  if (role === 'investor') return 'Investidor';
  return 'Leitor / cliente';
}

function portalJobTitle(value: unknown) {
  const role = normalizeFormiRole(value);
  if (role === 'admin') return 'Administrador AS Noticias';
  if (role === 'creative_partner') return 'Colaborador AS Noticias';
  if (role === 'investor') return 'Conta AS Noticias';
  return 'Conta AS Noticias';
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

function normalizeEmail(value: unknown) {
  return cleanText(value).toLowerCase();
}

function siteUrl() {
  return (readEnv('SITE_URL') || 'https://asnoticias.es').replace(/\/+$/, '');
}

function randomId(length: number) {
  return randomBytes(Math.ceil(length * 0.75) + 2).toString('base64url').slice(0, length);
}

function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

async function sendInviteEmail(email: string, name: string, accessUrl: string, role: FormiRole) {
  const apiKey = readEnv('SENDGRID_API_KEY');
  if (!apiKey) return false;

  const firstName = name.split(' ')[0] || name || 'parceiro';
  const roleLabel = formiAccessLabel(role).toLowerCase();
  const html = `
    <!doctype html>
    <html lang="es-ES">
      <body style="margin:0;background:#f6f7fb;color:#111111;font-family:Montserrat,Arial,sans-serif;">
        <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#f6f7fb;padding:32px 0;">
          <tr>
            <td align="center">
              <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="max-width:560px;background:#ffffff;border:1px solid #e9e9ef;">
                <tr><td style="padding:30px 32px 12px;color:#087ea4;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;">AS Noticias</td></tr>
                <tr><td style="padding:0 32px 12px;font-size:26px;line-height:1.18;font-weight:700;color:#111111;">Seu acesso ao AS Noticias</td></tr>
                <tr><td style="padding:0 32px 22px;font-size:15px;line-height:1.7;color:#4b4b55;">Olá, ${firstName}. Su acceso como ${roleLabel} ha sido creado en AS Noticias. Use el botón para crear la contraseña y entrar en el portal.</td></tr>
                <tr><td style="padding:0 32px 30px;"><a href="${accessUrl}" style="display:inline-block;background:#087ea4;color:#ffffff;text-decoration:none;padding:14px 20px;font-size:14px;font-weight:700;">Criar meu acesso</a></td></tr>
                <tr><td style="padding:0 32px 30px;font-size:12px;line-height:1.6;color:#777783;">Se o botão não funcionar, abra este link: <br><a href="${accessUrl}" style="color:#087ea4;">${accessUrl}</a></td></tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
    </html>
  `;

  const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      personalizations: [{ to: [{ email, name }], dynamic_template_data: { firstName, roleLabel, accessUrl } }],
      from: { email: readEnv('SENDGRID_FROM_EMAIL') || 'news@asnoticias.es', name: 'AS Noticias' },
      subject: 'Seu acesso ao AS Noticias',
      content: [{ type: 'text/html', value: html }],
      tracking_settings: {
        click_tracking: { enable: false, enable_text: false },
        open_tracking: { enable: false },
        subscription_tracking: { enable: false },
      },
    }),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`SendGrid falhou: ${response.status} ${text}`);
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
    return { errorStatus: 503, error: 'Configuração de autenticação ausente.' };
  }

  const token = getBearerToken(request);
  if (!token) return { errorStatus: 401, error: 'Sessão ausente.' };

  const authClient = createClient(supabaseUrl, supabaseReadKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await authClient.auth.getUser(token);
  if (error || !data.user) return { errorStatus: 401, error: 'Sessão inválida.' };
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
    return rows[0] || null;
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
    const [usersResult, invitesResult] = await Promise.all([
      pool.query(
        `
        select uid, email, name, username, role::text as role, avatar_url, profession, supabase_auth_id
        from public.users
        where role::text = any($1::text[])
        order by array_position($1::text[], role::text), name nulls last, email
        `,
        [formiEditorialTeamRoleValues],
      ),
      pool.query(
        `
        select id, email, display_name, role::text as role, active, slug, avatar_url, invited_at, invite_accepted_at
        from public.editorial_profiles
        where invite_accepted_at is null
        order by invited_at desc nulls last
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
      .select('id, email, display_name, role, active, slug, avatar_url, invited_at, invite_accepted_at')
      .is('invite_accepted_at', null)
      .order('invited_at', { ascending: false }),
  ]);
  if (usersError) throw usersError;

  const existingEmails = new Set((formiUsers || []).map((user) => cleanText(user.email).toLowerCase()).filter(Boolean));
  return [
    ...(formiUsers || []).map(memberFromFormiUser),
    ...((pendingInvites || [])
      .filter((profile) => mapPortalRole(profile.role) !== 'reader')
      .filter((profile) => !existingEmails.has(cleanText(profile.email).toLowerCase()))
      .map(memberFromPendingInvite)),
  ].sort(sortMembers);
}

function memberFromFormiUser(user) {
  const role = mapPortalRole(user.role);
  const displayName = cleanText(user.name, cleanText(user.email, 'Perfil AS Noticias'));
  return {
    id: cleanText(user.supabase_auth_id, cleanText(user.uid)),
    formi_user_uid: user.uid,
    formi_role: user.role,
    formi_role_label: formiAccessLabel(user.role),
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
    invited_at: null,
    invite_accepted_at: 'formi-user',
    account_source: 'formi',
  };
}

function memberFromPendingInvite(profile) {
  const formiRole = normalizeFormiRole(profile.role);
  return {
    id: cleanText(profile.id),
    formi_user_uid: null,
    formi_role: formiRole,
    formi_role_label: `${formiAccessLabel(formiRole)} · convite pendente`,
    email: cleanText(profile.email),
    display_name: cleanText(profile.display_name, cleanText(profile.email, 'Convite')),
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
      uid: randomId(10),
      open_id: `portal_${randomId(16)}`,
      email,
      name,
      role,
      login_method: 'portal_invite',
      supabase_auth_id: authId,
      onboarding_completed: true,
    })
    .select('uid')
    .single();
  if (error) throw error;
  return data.uid;
}

async function ensureAdmin(service, authUser) {
  const caller = await findFormiUser(service, authUser);
  if (mapPortalRole(caller?.role) !== 'admin') {
    return { errorStatus: 403, error: 'Apenas administradores do AS Noticias podem gerenciar equipe.' };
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
    response.status(503).json({ members: [], error: 'Service role ausente para equipe.' });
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
        response.status(400).json({ error: 'Email inválido.' });
        return;
      }
      if (!formiEditorialTeamRoleValues.includes(formiRole)) {
        response.status(400).json({ error: 'Convite editorial aceita apenas administrador ou parceiro criativo.' });
        return;
      }

      const authMetadata = {
        display_name: name,
        name,
        formi_role: formiRole,
        portal_role: mapPortalRole(formiRole),
      };
      const redirectTo = `${siteUrl()}/conta`;
      if (!readEnv('SENDGRID_API_KEY')) {
        response.status(503).json({ error: 'SendGrid ausente no ambiente do portal.' });
        return;
      }

      const { data: linkData, error: linkError } = await service.auth.admin.generateLink({
        type: 'invite',
        email,
        options: {
          data: authMetadata,
          redirectTo,
        },
      });
      if (linkError) throw linkError;

      const authId = linkData.user?.id || '';
      const actionLink = linkData.properties?.action_link;
      if (!authId || !actionLink) {
        response.status(500).json({ error: 'Não foi possível gerar o convite.' });
        return;
      }

      if (!authId) {
        response.status(500).json({ error: 'Não foi possível criar o usuário convidado.' });
        return;
      }

      await sendInviteEmail(email, name, actionLink, formiRole);
      await upsertFormiUserForInvite(service, authId, email, name, formiRole);
      response.status(200).json({ success: true, email_sent: true, role: mapPortalRole(formiRole), formi_role: formiRole });
      return;
    }

    if (request.method === 'PATCH') {
      const body = typeof request.body === 'object' ? request.body : JSON.parse(String(request.body || '{}'));
      const action = normalizeAction(body.action);
      const targetUid = cleanText(body.formi_user_uid);
      const targetId = cleanText(body.user_id);
      if (!action) {
        response.status(400).json({ error: 'Ação inválida.' });
        return;
      }

      if (targetUid) {
        const { data: target, error: targetError } = await service
          .from('users')
          .select('uid, role')
          .eq('uid', targetUid)
          .maybeSingle();
        if (targetError) throw targetError;
        if (!target) {
          response.status(404).json({ error: 'Usuário AS Noticias não encontrado.' });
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
            response.status(400).json({ error: 'Mantenha ao menos um administrador AS Noticias ativo.' });
            return;
          }
        }

        const nextRole = action === 'update_role'
          ? normalizeFormiRole(body.formi_role || body.role)
          : action === 'restore_access'
            ? 'creative_partner'
            : 'user';
        if (action === 'update_role' && !formiEditorialTeamRoleValues.includes(nextRole)) {
          response.status(400).json({ error: 'Acesso editorial aceita apenas administrador ou parceiro criativo.' });
          return;
        }
        const { error } = await service.from('users').update({ role: nextRole, updated_at: new Date().toISOString() }).eq('uid', targetUid);
        if (error) throw error;
        response.status(200).json({ success: true, role: mapPortalRole(nextRole), formi_role: nextRole });
        return;
      }

      if (targetId && (action === 'delete_account' || action === 'revoke_access')) {
        const { error } = await service.from('editorial_profiles').delete().eq('id', targetId);
        if (error) throw error;
        response.status(200).json({ success: true });
        return;
      }

      response.status(400).json({ error: 'Acesso inválido.' });
      return;
    }

    response.status(405).json({ error: 'Método não permitido.' });
  } catch (error) {
    console.error('formi-account-team error', error);
    response.status(500).json({ members: [], error: 'Falha ao carregar equipe AS Noticias.' });
  }
}
