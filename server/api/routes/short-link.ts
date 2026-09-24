import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { createClient } from '@supabase/supabase-js';
import { pgPoolConfig } from '../_database.js';
import { readEnv } from '../_env.js';

const { Pool } = pg;

const PORTAL_URL = 'https://asnoticias.es';
const databaseUrl = readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL');
const supabaseUrl = readEnv('VITE_PUBLIC_SUPABASE_URL', 'SUPABASE_URL');
const supabaseKey = readEnv('SUPABASE_SERVICE_ROLE_KEY', 'VITE_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY');

const pool = databaseUrl
  ? new Pool({
      ...pgPoolConfig(databaseUrl),
      max: 2,
      idleTimeoutMillis: 5000,
      connectionTimeoutMillis: 8000,
    })
  : null;

const supabaseAdmin = supabaseUrl && supabaseKey
  ? createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : null;

function queryValue(value: unknown) {
  return Array.isArray(value) ? value[0] : value;
}

function normalizeKind(value: unknown) {
  return String(value || '').trim().toLowerCase() === 'r' ? 'r' : 'l';
}

function normalizeCode(value: unknown) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function normalizeArticleSlug(value: unknown) {
  const raw = String(value || '').trim();
  const slug = raw
    .replace(/^https?:\/\/(?:www\.)?asnoticias\.es\/noticias?\//i, '')
    .replace(/^\/?noticias?\//i, '')
    .split(/[?#]/)[0]
    .trim()
    .toLowerCase();
  return /^[a-z0-9][a-z0-9-]{1,180}$/.test(slug) ? slug : '';
}

function cleanText(value: unknown, maxLength = 180) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function generatedCode() {
  return randomBytes(8).toString('base64url').replace(/[^a-zA-Z0-9]/g, '').toLowerCase().slice(0, 10);
}

function buildPortalUrl(path: string) {
  return `${PORTAL_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

function serializeRow(row: Record<string, unknown>) {
  const kind = String(row.kind || 'l');
  const code = String(row.code || '');
  const destinationPath = String(row.destination_path || '/');
  return {
    id: row.id,
    kind,
    code,
    label: row.label || '',
    campaign: row.campaign || '',
    destinationPath,
    destinationUrl: buildPortalUrl(destinationPath),
    shortUrl: `${PORTAL_URL}/${kind}/${code}`,
    active: row.active === true,
    clickCount: Number(row.click_count || 0),
    lastClickedAt: row.last_clicked_at || null,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  };
}

async function findOrCreateArticleShortLinkPool(slug: string) {
  if (!pool) return null;
  const destinationPath = `/noticia/${slug}`;

  const existing = await pool.query(
    `select id, kind, code, label, campaign, destination_path, active, click_count, last_clicked_at, created_at, updated_at
       from public.portal_short_links
      where kind = 'l'
        and active = true
        and destination_path = $1
        and coalesce(campaign, '') = 'article-short'
      order by created_at asc
      limit 1`,
    [destinationPath],
  );
  if (existing.rows[0]) return serializeRow(existing.rows[0]);

  const post = await pool.query(
    `select title
       from public.posts
      where slug = $1
        and status = 'published'
        and deleted_at is null
        and (published_at is null or published_at <= now())
      limit 1`,
    [slug],
  );
  if (!post.rows[0]) return null;

  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      const inserted = await pool.query(
        `insert into public.portal_short_links (kind, code, label, campaign, destination_path, active)
         values ('l', $1, $2, 'article-short', $3, true)
         returning id, kind, code, label, campaign, destination_path, active, click_count, last_clicked_at, created_at, updated_at`,
        [generatedCode(), cleanText(post.rows[0].title), destinationPath],
      );
      return serializeRow(inserted.rows[0]);
    } catch (error: any) {
      if (error?.code !== '23505') throw error;
    }
  }
  throw new Error('No se pudo crear un código único para la noticia.');
}

async function findOrCreateArticleShortLinkSupabase(slug: string) {
  if (!supabaseAdmin) return null;
  const destinationPath = `/noticia/${slug}`;

  const { data: existing, error: existingError } = await supabaseAdmin
    .from('portal_short_links')
    .select('id, kind, code, label, campaign, destination_path, active, click_count, last_clicked_at, created_at, updated_at')
    .eq('kind', 'l')
    .eq('active', true)
    .eq('destination_path', destinationPath)
    .eq('campaign', 'article-short')
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (existingError) throw existingError;
  if (existing) return serializeRow(existing);

  const { data: post, error: postError } = await supabaseAdmin
    .from('posts')
    .select('title')
    .eq('slug', slug)
    .eq('status', 'published')
    .is('deleted_at', null)
    .or(`published_at.is.null,published_at.lte.${new Date().toISOString()}`)
    .maybeSingle();
  if (postError) throw postError;
  if (!post) return null;

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const { data, error } = await supabaseAdmin
      .from('portal_short_links')
      .insert({
        kind: 'l',
        code: generatedCode(),
        label: cleanText(post.title),
        campaign: 'article-short',
        destination_path: destinationPath,
        active: true,
      })
      .select('id, kind, code, label, campaign, destination_path, active, click_count, last_clicked_at, created_at, updated_at')
      .maybeSingle();
    if (!error && data) return serializeRow(data);
    if (error?.code !== '23505') throw error;
  }
  throw new Error('No se pudo crear un código único para la noticia.');
}

async function articleShortLink(request: any, response: any) {
  const slug = normalizeArticleSlug(queryValue(request.query?.slug) || request.body?.slug || request.body?.destinationPath || request.body?.path);
  if (!slug) {
    response.status(400).json({ ok: false, error: 'Noticia inválida.' });
    return;
  }

  const link = await findOrCreateArticleShortLinkPool(slug)
    || await findOrCreateArticleShortLinkSupabase(slug);
  if (!link) {
    response.status(404).json({ ok: false, error: 'Noticia publicada no encontrada.' });
    return;
  }

  response.status(200).json({ ok: true, link });
}

async function publicRedirectWithPool(kind: string, code: string) {
  if (!pool) return '';
  const { rows } = await pool.query(
    `update public.portal_short_links
        set click_count = click_count + 1,
            last_clicked_at = now(),
            updated_at = now()
      where kind = $1
        and code = $2
        and active = true
      returning destination_path`,
    [kind, code],
  );
  return String(rows[0]?.destination_path || '');
}

async function publicRedirectWithSupabase(kind: string, code: string) {
  if (!supabaseAdmin) return '';
  const { data, error } = await supabaseAdmin
    .from('portal_short_links')
    .select('destination_path, click_count')
    .eq('kind', kind)
    .eq('code', code)
    .eq('active', true)
    .maybeSingle();
  if (error) throw error;
  const destinationPath = String(data?.destination_path || '');
  if (!destinationPath) return '';

  void supabaseAdmin
    .from('portal_short_links')
    .update({
      click_count: Number(data?.click_count || 0) + 1,
      last_clicked_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('kind', kind)
    .eq('code', code)
    .eq('active', true);

  return destinationPath;
}

async function publicRedirect(request: any, response: any) {
  const code = normalizeCode(queryValue(request.query?.code) || queryValue(request.query?.path));
  const kind = normalizeKind(queryValue(request.query?.kind));
  if (!code) {
    response.status(404).send('Link no encontrado.');
    return;
  }

  const destinationPath = await publicRedirectWithPool(kind, code)
    || await publicRedirectWithSupabase(kind, code);
  if (!destinationPath || !destinationPath.startsWith('/') || destinationPath.startsWith('//')) {
    response.status(404).send('Link no encontrado.');
    return;
  }

  response.setHeader('Cache-Control', 'no-store, max-age=0');
  response.setHeader('Location', buildPortalUrl(destinationPath));
  response.status(302).end();
}

export default async function handler(request: any, response: any) {
  try {
    response.setHeader('Cache-Control', 'no-store, max-age=0');
    const isReadMethod = request.method === 'GET' || request.method === 'HEAD';

    if (isReadMethod && String(request.query?.action || '').trim() === 'article') {
      await articleShortLink(request, response);
      return;
    }

    if (isReadMethod && (request.query?.code || request.query?.path)) {
      await publicRedirect(request, response);
      return;
    }

    response.status(405).json({ ok: false, error: 'Método no permitido.' });
  } catch (error) {
    console.error('short-link error', error);
    response.status(500).json({ ok: false, error: 'No se pudo procesar el link corto.' });
  }
}
