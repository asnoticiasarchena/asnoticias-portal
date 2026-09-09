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

const publicPostSelectFields = 'id, legacy_id, slug, title, subtitle, summary, content, category, tags, image_url, image_alt, image_caption, author_name, author_id, source_kind, status, is_breaking, is_featured, published_at, created_at, updated_at, deleted_at, editorial_meta';
const publicPostSummarySelectFields = 'id, legacy_id, slug, title, subtitle, summary, category, tags, image_url, image_alt, image_caption, author_name, author_id, source_kind, status, is_breaking, is_featured, published_at, created_at, updated_at, deleted_at, editorial_meta';

function toSingleValue(value: string | string[] | undefined) {
  const rawValue = Array.isArray(value) ? value[0] : value;
  return String(rawValue || '').trim();
}

function toLimit(value: string | string[] | undefined) {
  const rawValue = Array.isArray(value) ? value[0] : value;
  const parsed = Number.parseInt(rawValue || '48', 10);
  if (!Number.isFinite(parsed)) return 48;
  return Math.max(1, Math.min(parsed, 200));
}

function toOffset(value: string | string[] | undefined) {
  const rawValue = Array.isArray(value) ? value[0] : value;
  const parsed = Number.parseInt(rawValue || '0', 10);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, parsed);
}

function normalizeCategoryFilter(value: string | string[] | undefined) {
  const rawValue = toSingleValue(value);
  if (!rawValue || rawValue === 'todos' || rawValue === 'all') return '';
  return /^[a-z0-9_-]{2,48}$/i.test(rawValue) ? rawValue : '';
}

function escapeSupabaseOrValue(value: string) {
  return value.replace(/[(),]/g, '');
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
    const offset = toOffset(request.query?.offset);
    const lookup = toSingleValue(request.query?.slug || request.query?.id);
    const categoryFilter = lookup ? '' : normalizeCategoryFilter(request.query?.category || request.query?.categoria);
    const summaryView = !lookup && ['summary', 'list'].includes(toSingleValue(request.query?.view).toLowerCase());
    if (!pool) {
      const supabase = createClient(supabaseUrl!, supabaseKey!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      let query = supabase
        .from('posts')
        .select(summaryView ? publicPostSummarySelectFields : publicPostSelectFields, { count: lookup ? undefined : 'exact' })
        .eq('status', 'published')
        .is('deleted_at', null)
        .or(`published_at.is.null,published_at.lte.${new Date().toISOString()}`);

      if (lookup) {
        const safeLookup = escapeSupabaseOrValue(lookup);
        query = query
          .or(`slug.eq.${safeLookup},id.eq.${safeLookup},legacy_id.eq.${safeLookup}`)
          .limit(1);
      } else {
        if (categoryFilter) query = query.eq('category', categoryFilter);
        query = query
          .order('published_at', { ascending: false, nullsFirst: false })
          .order('created_at', { ascending: false })
          .range(offset, offset + limit - 1);
      }

      const { data, error, count } = await query;

      if (error) throw error;
      response.status(200).json({
        posts: data || [],
        total: lookup ? (data || []).length : count ?? (data || []).length,
        limit,
        offset: lookup ? 0 : offset,
        hasMore: lookup ? false : (count != null ? offset + (data || []).length < count : (data || []).length === limit),
      });
      return;
    }

    try {
      const queryParams: unknown[] = [];
      let lookupWhere = '';
      let categoryWhere = '';
      if (lookup) {
        queryParams.push(lookup);
        lookupWhere = `and (slug = $${queryParams.length} or id::text = $${queryParams.length} or legacy_id::text = $${queryParams.length})`;
      } else if (categoryFilter) {
        queryParams.push(categoryFilter);
        categoryWhere = `and category = $${queryParams.length}`;
      }
      const limitParam = queryParams.length + 1;
      const offsetParam = queryParams.length + 2;
      if (!lookup) queryParams.push(limit, offset);

      const { rows } = await pool.query(
        `
        select
          ${lookup ? '' : 'count(*) over()::int as total_count,'}
          id,
          legacy_id,
          slug,
          title,
          subtitle,
          summary,
          ${summaryView ? `'[]'::jsonb as content` : 'content'},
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
          ${lookupWhere}
          ${categoryWhere}
        order by coalesce(published_at, created_at) desc
        limit ${lookup ? '1' : `$${limitParam}`}
        ${lookup ? '' : `offset $${offsetParam}`}
        `,
        queryParams,
      );

      const total = lookup ? rows.length : Number(rows[0]?.total_count || 0);
      const posts = rows.map(({ total_count, ...row }) => row);
      response.status(200).json({
        posts,
        total,
        limit,
        offset: lookup ? 0 : offset,
        hasMore: lookup ? false : offset + posts.length < total,
      });
    } catch (poolError) {
      console.error('Falha no acesso via pool, tentando supabase público.', poolError);

      const supabase = createClient(supabaseUrl!, supabaseKey!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      let query = supabase
        .from('posts')
        .select(summaryView ? publicPostSummarySelectFields : publicPostSelectFields, { count: lookup ? undefined : 'exact' })
        .eq('status', 'published')
        .is('deleted_at', null)
        .or(`published_at.is.null,published_at.lte.${new Date().toISOString()}`);

      if (lookup) {
        const safeLookup = escapeSupabaseOrValue(lookup);
        query = query
          .or(`slug.eq.${safeLookup},id.eq.${safeLookup},legacy_id.eq.${safeLookup}`)
          .limit(1);
      } else {
        if (categoryFilter) query = query.eq('category', categoryFilter);
        query = query
          .order('published_at', { ascending: false, nullsFirst: false })
          .order('created_at', { ascending: false })
          .range(offset, offset + limit - 1);
      }

      const { data, error, count } = await query;

      if (error) throw error;
      response.status(200).json({
        posts: data || [],
        total: lookup ? (data || []).length : count ?? (data || []).length,
        limit,
        offset: lookup ? 0 : offset,
        hasMore: lookup ? false : (count != null ? offset + (data || []).length < count : (data || []).length === limit),
      });
    }
  } catch (error) {
    console.error('public-posts error', error);
    response.status(500).json({ posts: [], error: 'Falha ao carregar posts' });
  }
}
