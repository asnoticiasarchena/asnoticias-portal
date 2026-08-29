import pg from 'pg';
import { createClient } from '@supabase/supabase-js';
import { pgPoolConfig } from '../server/api/_database.js';
import { readEnv } from '../server/api/_env.js';

const { Pool } = pg;

const databaseUrl = readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL');
const supabaseUrl = readEnv('VITE_PUBLIC_SUPABASE_URL', 'SUPABASE_URL');
const supabaseKey = readEnv('SUPABASE_SERVICE_ROLE_KEY', 'VITE_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY');

const pool = (() => {
  if (!databaseUrl) return null;

  try {
    return new Pool({
      ...pgPoolConfig(databaseUrl),
      max: 2,
      idleTimeoutMillis: 5000,
      connectionTimeoutMillis: 8000,
    });
  } catch (error) {
    console.error('Falha ao inicializar pool PostgreSQL', error);
    return null;
  }
})();

function toLimit(value: string | string[] | undefined) {
  const rawValue = Array.isArray(value) ? value[0] : value;
  const parsed = Number.parseInt(rawValue || '120', 10);
  if (!Number.isFinite(parsed)) return 120;
  return Math.max(1, Math.min(parsed, 200));
}

export default async function handler(request, response) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store, max-age=0');

  if (!pool && (!supabaseUrl || !supabaseKey)) {
    response.status(503).json({ posts: [], error: 'Configuração de posts ausente' });
    return;
  }

  try {
    const limit = toLimit(request.query?.limit);
    if (!pool) {
      const supabase = createClient(supabaseUrl!, supabaseKey!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await supabase
        .from('posts')
        .select('id, legacy_id, slug, title, subtitle, summary, content, category, tags, image_url, image_alt, image_caption, author_name, author_id, source_kind, status, is_breaking, is_featured, published_at, created_at, updated_at, deleted_at, editorial_meta')
        .eq('status', 'published')
        .is('deleted_at', null)
        .or(`published_at.is.null,published_at.lte.${new Date().toISOString()}`)
        .order('published_at', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error) throw error;
      response.status(200).json({ posts: data || [] });
      return;
    }

    try {
      const { rows } = await pool.query(
        `
        select
          id,
          legacy_id,
          slug,
          title,
          subtitle,
          summary,
          content,
          category,
          tags,
          image_url,
          image_alt,
          image_caption,
          author_name,
          author_id,
          source_kind,
          status,
          is_breaking,
          is_featured,
          published_at,
          created_at,
          updated_at,
          deleted_at,
          editorial_meta
        from public.posts
        where status = 'published'
          and deleted_at is null
          and (published_at is null or published_at <= now())
        order by coalesce(published_at, created_at) desc
        limit $1
        `,
        [limit],
      );

      response.status(200).json({ posts: rows });
    } catch (poolError) {
      console.error('Falha no acesso via pool, tentando supabase público.', poolError);

      const supabase = createClient(supabaseUrl!, supabaseKey!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await supabase
        .from('posts')
        .select('id, legacy_id, slug, title, subtitle, summary, content, category, tags, image_url, image_alt, image_caption, author_name, author_id, source_kind, status, is_breaking, is_featured, published_at, created_at, updated_at, deleted_at, editorial_meta')
        .eq('status', 'published')
        .is('deleted_at', null)
        .or(`published_at.is.null,published_at.lte.${new Date().toISOString()}`)
        .order('published_at', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error) throw error;
      response.status(200).json({ posts: data || [] });
    }
  } catch (error) {
    console.error('public-posts error', error);
    response.status(500).json({ posts: [], error: 'Falha ao carregar posts' });
  }
}
