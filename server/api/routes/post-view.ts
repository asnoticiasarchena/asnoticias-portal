import crypto from 'node:crypto';
import pg from 'pg';
import { createClient } from '@supabase/supabase-js';
import { pgPoolConfig } from '../_database.js';
import { readEnv } from '../_env.js';

const { Pool } = pg;

const databaseUrl = readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL');
const supabaseUrl = readEnv('VITE_PUBLIC_SUPABASE_URL', 'SUPABASE_URL').replace(/\/+$/, '');
const supabaseServiceRoleKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
const viewSigningSecret = readEnv('POST_VIEW_SIGNING_SECRET', 'SUPABASE_SERVICE_ROLE_KEY', 'DATABASE_URL');
const siteUrl = (readEnv('SITE_URL', 'VITE_SITE_URL') || 'https://asnoticias.es').replace(/\/+$/, '');

const pool = databaseUrl
  ? new Pool({
    ...pgPoolConfig(databaseUrl),
    max: 2,
    idleTimeoutMillis: 5000,
    connectionTimeoutMillis: 8000,
  })
  : null;

const supabaseAdmin = supabaseUrl && supabaseServiceRoleKey
  ? createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  : null;

const INTERNAL_ROLES = new Set([
  'admin',
  'administrator',
  'owner',
  'super_admin',
  'editor',
  'partner',
]);

const BOT_UA_PATTERN = /bot|crawler|spider|crawling|preview|facebookexternalhit|facebot|whatsapp|telegrambot|twitterbot|linkedinbot|slackbot|discordbot|google-inspectiontool|lighthouse|pagespeed|pingdom|uptime|monitoring|headlesschrome|phantomjs/i;

function safeText(value: unknown, limit = 500) {
  return String(value || '').trim().slice(0, limit);
}

function headerValue(headers: Record<string, unknown> | undefined, name: string) {
  const value = headers?.[name] || headers?.[name.toLowerCase()];
  if (Array.isArray(value)) return safeText(value[0]);
  return safeText(value);
}

async function readPayload(request: any) {
  if (typeof request.body === 'string') {
    try {
      return JSON.parse(request.body);
    } catch {
      return {};
    }
  }
  return request.body || {};
}

function getOrigin(value: string) {
  if (!value) return '';
  try {
    return new URL(value).origin;
  } catch {
    return '';
  }
}

function allowedOrigins() {
  const origins = new Set(['https://asnoticias.es', 'https://www.asnoticias.es']);
  for (const value of [
    siteUrl,
    readEnv('PORTAL_PUBLIC_URL'),
    readEnv('VITE_PUBLIC_SITE_URL'),
    readEnv('VERCEL_URL') ? `https://${readEnv('VERCEL_URL')}` : '',
  ]) {
    const origin = getOrigin(value);
    if (origin) origins.add(origin);
  }
  return origins;
}

function isAllowedRequest(request: any) {
  const origin = getOrigin(headerValue(request.headers, 'origin'));
  const referrerOrigin = getOrigin(headerValue(request.headers, 'referer'));
  const allowed = allowedOrigins();
  const candidate = origin || referrerOrigin;
  if (!candidate) return false;
  if (candidate.startsWith('http://localhost:') || candidate.startsWith('http://127.0.0.1:')) return true;
  return allowed.has(candidate);
}

function parseCookies(cookieHeader: string) {
  const cookies: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const [name, ...rawValue] = part.trim().split('=');
    if (!name) continue;
    const value = rawValue.join('=') || '';
    try {
      cookies[name] = decodeURIComponent(value);
    } catch {
      cookies[name] = value;
    }
  }
  return cookies;
}

function viewerCookie(request: any) {
  const cookies = parseCookies(headerValue(request.headers, 'cookie'));
  const existing = safeText(cookies.asnoticias_viewer, 80);
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(existing)) {
    return { value: existing, isNew: false };
  }
  return { value: crypto.randomUUID(), isNew: true };
}

function setViewerCookie(response: any, value: string) {
  const isProduction = process.env.NODE_ENV === 'production';
  const secure = isProduction ? '; Secure' : '';
  response.setHeader(
    'Set-Cookie',
    `asnoticias_viewer=${encodeURIComponent(value)}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure}`,
  );
}

function hmac(value: string) {
  return crypto.createHmac('sha256', viewSigningSecret || 'asnoticias-post-views')
    .update(value)
    .digest('hex');
}

function clientIp(request: any) {
  const forwarded = headerValue(request.headers, 'x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return headerValue(request.headers, 'x-real-ip') || safeText(request.socket?.remoteAddress, 120);
}

function bearerToken(request: any) {
  const authorization = headerValue(request.headers, 'authorization');
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  return safeText(match?.[1], 5000);
}

function normalizeRole(value: unknown) {
  return String(value || '').trim().toLowerCase();
}

async function isInternalEditorialUser(request: any) {
  const token = bearerToken(request);
  if (!token || !supabaseAdmin) return false;

  try {
    const { data, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !data?.user?.id) return false;

    const userId = data.user.id;
    const email = String(data.user.email || '').toLowerCase();

    const roleChecks: PromiseLike<string[]>[] = [
      supabaseAdmin
        .from('editorial_profiles')
        .select('role,active')
        .eq('id', userId)
        .limit(1)
        .then(({ data: rows }) => (rows || [])
          .filter((row: any) => row.active !== false)
          .map((row: any) => normalizeRole(row.role))),
    ];

    if (email) {
      roleChecks.push(
        supabaseAdmin
          .from('editorial_profiles')
          .select('role,active')
          .eq('email', email)
          .limit(1)
          .then(({ data: rows }) => (rows || [])
            .filter((row: any) => row.active !== false)
            .map((row: any) => normalizeRole(row.role))),
      );
    }

    const roles = (await Promise.allSettled(roleChecks))
      .flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
    return roles.some((role) => INTERNAL_ROLES.has(role));
  } catch {
    return false;
  }
}

async function recordView({ slug, sessionHash, visitorHash, userAgent, referrer }: {
  slug: string;
  sessionHash: string;
  visitorHash: string;
  userAgent: string;
  referrer: string;
}) {
  if (!pool) throw new Error('Database pool unavailable.');

  const client = await pool.connect();
  try {
    await client.query('begin');

    const postResult = await client.query(
      `
      select id, slug
      from public.posts
      where slug = $1
        and status = 'published'
        and deleted_at is null
        and (published_at is null or published_at <= now())
      limit 1
      `,
      [slug],
    );

    const postId = postResult.rows[0]?.id;
    const postSlug = postResult.rows[0]?.slug;
    if (!postId) {
      await client.query('rollback');
      return { tracked: false, reason: 'not_found', total: null };
    }

    const eventResult = await client.query(
      `
      insert into public.post_view_events
        (post_id, viewed_on, session_hash, visitor_hash, user_agent, referrer)
      values
        ($1, (now() at time zone 'Europe/Madrid')::date, $2, $3, $4, $5)
      on conflict do nothing
      returning id
      `,
      [postId, sessionHash, visitorHash, safeText(userAgent, 500), safeText(referrer, 500)],
    );

    const tracked = eventResult.rowCount > 0;
    let total = null;

    if (tracked) {
      const incrementResult = await client.query(
        `
        insert into public.post_view_daily (post_id, post_slug, viewed_on, view_count)
        values ($1, $2, (now() at time zone 'Europe/Madrid')::date, 1)
        on conflict (post_slug, viewed_on)
        do update set
          view_count = public.post_view_daily.view_count + 1,
          post_id = excluded.post_id,
          updated_at = now()
        returning view_count
        `,
        [postId, postSlug],
      );
      total = Number(incrementResult.rows[0]?.view_count || 0);
    } else {
      const totalResult = await client.query(
        `
        select view_count
        from public.post_view_daily
        where post_slug = $1
          and viewed_on = (now() at time zone 'Europe/Madrid')::date
        limit 1
        `,
        [postSlug],
      );
      total = Number(totalResult.rows[0]?.view_count || 0);
    }

    await client.query('commit');
    return { tracked, reason: tracked ? 'tracked' : 'duplicate', total };
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export default async function handler(request: any, response: any) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');

  if (request.method !== 'POST') {
    response.status(405).json({ success: false, error: 'Método no permitido.' });
    return;
  }

  if (!pool || !viewSigningSecret) {
    response.status(503).json({ success: false, error: 'Tracking no configurado.' });
    return;
  }

  if (!isAllowedRequest(request)) {
    response.status(403).json({ success: false, error: 'Origen no permitido.' });
    return;
  }

  const userAgent = headerValue(request.headers, 'user-agent');
  if (!userAgent || BOT_UA_PATTERN.test(userAgent)) {
    response.status(200).json({ success: true, tracked: false, reason: 'ignored_bot' });
    return;
  }

  try {
    const body = await readPayload(request);
    const slug = safeText(body.slug, 180);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(slug)) {
      response.status(400).json({ success: false, error: 'Slug inválido.' });
      return;
    }

    const { value: viewerId, isNew } = viewerCookie(request);
    if (isNew) setViewerCookie(response, viewerId);

    if (await isInternalEditorialUser(request)) {
      response.status(200).json({ success: true, tracked: false, reason: 'internal_user' });
      return;
    }

    const ip = clientIp(request);
    const referrer = headerValue(request.headers, 'referer');
    const sessionHash = hmac(`session:${viewerId}`);
    const visitorHash = hmac(`visitor:${ip}:${userAgent}`);
    const result = await recordView({ slug, sessionHash, visitorHash, userAgent, referrer });

    response.status(200).json({ success: true, ...result });
  } catch (error) {
    console.error('post-view tracking error', error);
    response.status(500).json({ success: false, error: 'Falha ao registrar visualização.' });
  }
}
