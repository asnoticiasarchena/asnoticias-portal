import pg from 'pg';
import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';
import { pgPoolConfig } from '../server/api/_database.js';
import { readEnv } from '../server/api/_env.js';

const { Pool } = pg;

const databaseUrl = readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL');
const supabaseUrl = readEnv('VITE_PUBLIC_SUPABASE_URL', 'SUPABASE_URL');
const supabaseServiceRoleKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
const supabaseReadKey = supabaseServiceRoleKey || readEnv('VITE_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY');

const pool = databaseUrl
  ? new Pool({
      ...pgPoolConfig(databaseUrl),
      max: 2,
    })
  : null;

function mapPortalRole(value: unknown) {
  const role = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/-/g, '_');

  if (role === 'admin' || role === 'administrator' || role === 'owner') return 'admin';
  if (['editor', 'editorial_editor', 'redactor', 'redator', 'periodista', 'jornalista', 'guest_editor', 'editor_convidado'].includes(role)) return 'editor';
  if (role === 'creative_partner' || role === 'parceiro_criativo' || role === 'partner') return 'partner';
  if (['collaborator', 'creative_director', 'reader', 'user', 'cliente', 'client', 'ondemand', 'on_demand', 'customer', 'investor'].includes(role)) return 'reader';
  return null;
}

function getBearerToken(request: { headers: Record<string, string | string[] | undefined> }) {
  const rawHeader = request.headers.authorization || request.headers.Authorization;
  const header = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  const match = String(header || '').match(/^Bearer\s+(.+)$/i);
  return match?.[1] || '';
}

function cleanText(value: unknown, max = 240) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function cleanLongText(value: unknown, max = 300) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function normalizeUsername(value: unknown) {
  const normalized = String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return normalized || 'perfil-formi';
}

function normalizeNullableUrl(value: unknown) {
  const raw = cleanText(value, 500);
  if (!raw) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.toString();
  } catch {
    return null;
  }
}

function getRequestBody(request: { body?: unknown }) {
  if (!request.body) return {};
  if (typeof request.body === 'object') return request.body as Record<string, unknown>;
  if (typeof request.body === 'string') {
    try {
      return JSON.parse(request.body) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return {};
}

function safeFileName(value: unknown) {
  const base = String(value || 'avatar.webp')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return base.endsWith('.webp') ? base : `${base || 'avatar'}.webp`;
}

async function getAuthUser(request) {
  if (!supabaseUrl || !supabaseReadKey) {
    return { errorStatus: 503, error: 'Configuração de autenticação ausente.' };
  }

  const token = getBearerToken(request);
  if (!token) {
    return { errorStatus: 401, error: 'Sessão ausente.' };
  }

  const supabase = createClient(supabaseUrl, supabaseReadKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await supabase.auth.getUser(token);
  const authUser = authData.user;

  if (authError || !authUser) {
    return { errorStatus: 401, error: 'Sessão inválida.' };
  }

  return { authUser };
}

async function findFormiUser(authUser) {
  const email = String(authUser.email || '').toLowerCase();
  const { rows } = await pool!.query(
    `
    select
      uid,
      email,
      name,
      username,
      role,
      avatar_url,
      profession,
      bio,
      website_url,
      linkedin_url,
      instagram_url,
      x_url,
      youtube_url,
      public_email,
      supabase_auth_id
    from public.users
    where supabase_auth_id = $1
       or lower(coalesce(email, '')) = $2
    order by case when supabase_auth_id = $1 then 0 else 1 end
    limit 1
    `,
    [authUser.id, email],
  );
  return rows[0] || null;
}

function sendProfile(response, profile) {
  const portalRole = mapPortalRole(profile?.role);
  response.status(200).json({
    profile,
    role: portalRole,
    formi_role: profile?.role || null,
  });
}

async function updateProfile(request, response, authUser) {
  if (!supabaseServiceRoleKey) {
    response.status(503).json({ error: 'Service role ausente para salvar perfil.' });
    return;
  }
  const current = await findFormiUser(authUser);
  if (!current?.uid) {
    response.status(404).json({ error: 'Conta AS Noticias não encontrada.' });
    return;
  }

  const body = getRequestBody(request);
  const displayName = cleanText(body.display_name || body.name, 160) || current.name || String(authUser.email || '').split('@')[0] || 'Perfil AS Noticias';
  const baseUsername = normalizeUsername(body.username || body.slug || displayName);
  const avatarUrl = normalizeNullableUrl(body.avatar_url);
  const payload = {
    name: displayName,
    avatar_url: avatarUrl,
    profession: cleanText(body.profession || body.job_title, 160) || null,
    bio: cleanLongText(body.bio, 300) || null,
    website_url: normalizeNullableUrl(body.website_url),
    linkedin_url: normalizeNullableUrl(body.linkedin_url),
    instagram_url: normalizeNullableUrl(body.instagram_url),
    x_url: normalizeNullableUrl(body.x_url),
    youtube_url: normalizeNullableUrl(body.youtube_url),
    public_email: cleanText(body.public_email, 180) || null,
  };

  let profile = null;
  let lastError = null;
  for (let suffix = 1; suffix <= 100; suffix += 1) {
    const username = suffix === 1 ? baseUsername : `${baseUsername}-${suffix}`;
    try {
      const { rows } = await pool!.query(
        `
        update public.users
        set
          name = $1,
          username = $2,
          avatar_url = $3,
          profession = $4,
          bio = $5,
          website_url = $6,
          linkedin_url = $7,
          instagram_url = $8,
          x_url = $9,
          youtube_url = $10,
          public_email = $11,
          supabase_auth_id = coalesce(supabase_auth_id, $12),
          updated_at = now()
        where uid = $13
        returning
          uid,
          email,
          name,
          username,
          role,
          avatar_url,
          profession,
          bio,
          website_url,
          linkedin_url,
          instagram_url,
          x_url,
          youtube_url,
          public_email,
          supabase_auth_id
        `,
        [
          payload.name,
          username,
          payload.avatar_url,
          payload.profession,
          payload.bio,
          payload.website_url,
          payload.linkedin_url,
          payload.instagram_url,
          payload.x_url,
          payload.youtube_url,
          payload.public_email,
          authUser.id,
          current.uid,
        ],
      );
      profile = rows[0] || null;
      break;
    } catch (error) {
      lastError = error;
      const errorText = `${error?.code || ''} ${error?.message || ''}`.toLowerCase();
      if (!errorText.includes('duplicate') && !errorText.includes('unique')) throw error;
    }
  }

  if (!profile) throw lastError || new Error('Não foi possível salvar perfil.');
  sendProfile(response, profile);
}

async function uploadAvatar(request, response, authUser) {
  if (!supabaseUrl || !supabaseServiceRoleKey) {
    response.status(503).json({ error: 'Service role ausente para enviar foto.' });
    return;
  }

  const body = getRequestBody(request);
  const dataBase64 = String(body.dataBase64 || '').replace(/^data:[^;]+;base64,/i, '');
  const contentType = cleanText(body.contentType, 80) || 'image/webp';
  if (!/^image\/(webp|png|jpeg|jpg|avif)$/i.test(contentType) || !dataBase64) {
    response.status(400).json({ error: 'Imagem inválida.' });
    return;
  }

  const buffer = Buffer.from(dataBase64, 'base64');
  if (!buffer.length || buffer.length > 6 * 1024 * 1024) {
    response.status(400).json({ error: 'Imagem inválida ou muito grande.' });
    return;
  }

  const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const objectPath = `avatars/${authUser.id}/${crypto.randomUUID()}-${safeFileName(body.fileName)}`;
  const { error: uploadError } = await supabase.storage.from('post-images').upload(objectPath, buffer, {
    contentType: 'image/webp',
    cacheControl: '31536000',
    upsert: false,
  });
  if (uploadError) throw uploadError;
  const { data } = supabase.storage.from('post-images').getPublicUrl(objectPath);
  response.status(200).json({ avatar_url: data.publicUrl });
}

export default async function handler(request, response) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');

  if (!pool || !supabaseUrl || !supabaseReadKey) {
    response.status(503).json({ error: 'Configuração de autenticação ausente.' });
    return;
  }

  const auth = await getAuthUser(request);
  if (!auth.authUser) {
    response.status(auth.errorStatus || 401).json({ error: auth.error || 'Sessão inválida.' });
    return;
  }

  try {
    if (request.method === 'PATCH') {
      await updateProfile(request, response, auth.authUser);
      return;
    }
    if (request.method === 'POST') {
      await uploadAvatar(request, response, auth.authUser);
      return;
    }
    if (request.method !== 'GET') {
      response.status(405).json({ error: 'Método não permitido.' });
      return;
    }

    const profile = await findFormiUser(auth.authUser);
    sendProfile(response, profile);
  } catch (error) {
    console.error('formi-account-profile error', error);
    response.status(500).json({ error: 'Falha ao salvar/carregar conta AS Noticias.' });
  }
}
