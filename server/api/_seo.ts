import pg from 'pg';
import { createClient } from '@supabase/supabase-js';
import { pgPoolConfig } from './_database.js';
import { readEnv } from './_env.js';

const { Pool } = pg;

export const PORTAL_URL = 'https://asnoticias.es';
export const PUBLICATION_NAME = 'AS Noticias';

const databaseUrl = readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL');
const supabaseUrl = readEnv('VITE_PUBLIC_SUPABASE_URL', 'SUPABASE_URL');
const supabaseKey = readEnv('SUPABASE_SERVICE_ROLE_KEY', 'VITE_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY');

export interface SeoPost {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  content?: unknown;
  category: string | null;
  tags: string[] | null;
  image_url: string | null;
  image_alt?: string | null;
  image_caption?: string | null;
  author_name?: string | null;
  published_at: string | null;
  updated_at: string | null;
  created_at: string | null;
}

const pool = databaseUrl
  ? new Pool({
    ...pgPoolConfig(databaseUrl),
    max: 2,
    idleTimeoutMillis: 5000,
    connectionTimeoutMillis: 8000,
  })
  : null;

export function escapeXml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function slugify(value = '') {
  return String(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 110) || 'noticia';
}

export function toIsoDate(value: unknown) {
  const date = new Date(String(value || Date.now()));
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

export function toPortalImageUrl(value: string | null | undefined, fallback = '') {
  const raw = String(value || '').trim();
  if (!raw) return fallback;

  try {
    const url = new URL(raw, PORTAL_URL);
    const marker = '/storage/v1/object/public/post-images/';
    const markerIndex = url.pathname.indexOf(marker);
    if (/\.supabase\.co$/i.test(url.hostname) && markerIndex >= 0) {
      const objectPath = url.pathname.slice(markerIndex + marker.length).replace(/^\/+/, '');
      return `${PORTAL_URL}/storage/post-images/${objectPath}`;
    }
    if (url.origin === PORTAL_URL && url.pathname.startsWith('/storage/post-images/')) {
      return `${PORTAL_URL}${url.pathname}`;
    }
    return url.toString();
  } catch {
    return raw.startsWith('/storage/post-images/') ? `${PORTAL_URL}${raw}` : raw;
  }
}

function normalizePost(row: Record<string, unknown>): SeoPost {
  return {
    id: String(row.id || ''),
    slug: String(row.slug || slugify(String(row.title || ''))),
    title: String(row.title || ''),
    summary: row.summary == null ? null : String(row.summary),
    content: row.content,
    category: row.category == null ? null : String(row.category),
    tags: Array.isArray(row.tags) ? row.tags.map(String) : null,
    image_url: row.image_url == null ? null : String(row.image_url),
    image_alt: row.image_alt == null ? null : String(row.image_alt),
    image_caption: row.image_caption == null ? null : String(row.image_caption),
    author_name: row.author_name == null ? null : String(row.author_name),
    published_at: row.published_at == null ? null : String(row.published_at),
    updated_at: row.updated_at == null ? null : String(row.updated_at),
    created_at: row.created_at == null ? null : String(row.created_at),
  };
}

export async function collectPublishedPosts(limit = 5000): Promise<SeoPost[]> {
  const boundedLimit = Math.max(1, Math.min(Number(limit) || 5000, 50000));

  if (pool) {
    try {
      const { rows } = await pool.query(
        `
        select
          id,
          slug,
          title,
          summary,
          content,
          category,
          tags,
          image_url,
          image_alt,
          image_caption,
          author_name,
          published_at,
          updated_at,
          created_at
        from public.posts
        where status = 'published'::public.post_status
          and deleted_at is null
          and (published_at is null or published_at <= now())
        order by coalesce(published_at, created_at) desc
        limit $1
        `,
        [boundedLimit],
      );
      return rows.map(normalizePost).filter((post) => post.slug && post.title);
    } catch (error) {
      console.error('SEO Postgres indisponivel, tentando Supabase REST.', error);
    }
  }

  if (!supabaseUrl || !supabaseKey) return [];
  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase
    .from('posts')
    .select('id, slug, title, summary, content, category, tags, image_url, image_alt, image_caption, author_name, published_at, updated_at, created_at')
    .eq('status', 'published')
    .is('deleted_at', null)
    .or(`published_at.is.null,published_at.lte.${new Date().toISOString()}`)
    .order('published_at', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .limit(boundedLimit);

  if (error) throw error;
  return (data || []).map(normalizePost).filter((post) => post.slug && post.title);
}
