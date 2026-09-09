import pg from 'pg';
import { createClient } from '@supabase/supabase-js';
import { pgPoolConfig } from '../server/api/_database.js';
import { readEnv } from '../server/api/_env.js';

const { Pool } = pg;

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

function mapPortalRole(value: unknown) {
  const role = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/-/g, '_');

  if (role === 'admin' || role === 'administrator' || role === 'owner' || role === 'super_admin') return 'admin';
  if (['editor', 'editorial_editor', 'redactor', 'redator', 'periodista', 'jornalista', 'guest_editor', 'editor_convidado'].includes(role)) return 'editor';
  if (['creative_partner', 'parceiro_criativo', 'parceiro', 'partner', 'partner_editorial', 'parceiro_editorial'].includes(role)) return 'partner';
  if (['collaborator', 'creative_director', 'reader', 'user', 'cliente', 'client', 'ondemand', 'on_demand', 'on_demand_user', 'customer', 'consumer', 'investor'].includes(role)) return 'reader';
  return null;
}

function getBearerToken(request: { headers: Record<string, string | string[] | undefined> }) {
  const rawHeader = request.headers.authorization || request.headers.Authorization;
  const header = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  const match = String(header || '').match(/^Bearer\s+(.+)$/i);
  return match?.[1] || '';
}

function toLimit(value: string | string[] | undefined) {
  const rawValue = Array.isArray(value) ? value[0] : value;
  const parsed = Number.parseInt(rawValue || '20', 10);
  if (!Number.isFinite(parsed)) return 20;
  return Math.max(1, Math.min(parsed, 500));
}

function toOffset(value: string | string[] | undefined) {
  const rawValue = Array.isArray(value) ? value[0] : value;
  const parsed = Number.parseInt(rawValue || '0', 10);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, parsed);
}

function firstQueryValue(value: string | string[] | undefined) {
  return String(Array.isArray(value) ? value[0] || '' : value || '').trim();
}

function cleanSearchValue(value: string | string[] | undefined) {
  return firstQueryValue(value)
    .replace(/[%_]/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 120);
}

function normalizeStatusFilter(value: string | string[] | undefined) {
  const status = firstQueryValue(value).toLowerCase();
  return ['draft', 'pending_review', 'published', 'scheduled', 'rejected', 'archived', 'cancelled'].includes(status)
    ? status
    : '';
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export default async function handler(request, response) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');

  if (!pool || !supabaseUrl || !supabaseKey) {
    response.status(503).json({ posts: [], error: 'Configuração editorial ausente.' });
    return;
  }

  const token = getBearerToken(request);
  if (!token) {
    response.status(401).json({ posts: [], error: 'Sessão ausente.' });
    return;
  }

  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await supabase.auth.getUser(token);
  const authUser = authData.user;

  if (authError || !authUser) {
    response.status(401).json({ posts: [], error: 'Sessão inválida.' });
    return;
  }

  try {
    const email = String(authUser.email || '').toLowerCase();
    const { rows: userRows } = await pool.query(
      `
      select uid, email, name, role, supabase_auth_id
      from public.users
      where supabase_auth_id = $1
         or lower(coalesce(email, '')) = $2
      order by case when supabase_auth_id = $1 then 0 else 1 end
      limit 1
      `,
      [authUser.id, email],
    );
    const appUser = userRows[0] || null;
    const role = mapPortalRole(appUser?.role || authUser.app_metadata?.formi_role || authUser.app_metadata?.portal_role);

    if (!role || role === 'reader') {
      response.status(403).json({ posts: [], error: 'Sem acesso editorial.' });
      return;
    }

    const preview = firstQueryValue(request.query?.preview || request.query?.slug || request.query?.post_id);
    if (preview) {
      const previewParams: unknown[] = [preview];
      const identityWhere = isUuid(preview) ? 'id = $1' : 'slug = $1';
      let previewScopeWhere = '';
      if (role !== 'admin') {
        previewParams.push(authUser.id);
        previewScopeWhere = `and author_id = $${previewParams.length}`;
      }
      const { rows: previewRows } = await pool.query(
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
        where deleted_at is null
          and ${identityWhere}
          ${previewScopeWhere}
        limit 1
        `,
        previewParams,
      );
      response.status(200).json({ post: previewRows[0] || null, preview: true, role });
      return;
    }

    const limit = toLimit(request.query?.limit);
    const offset = toOffset(request.query?.offset);
    const statusFilter = normalizeStatusFilter(request.query?.status);
    const search = cleanSearchValue(request.query?.q || request.query?.query);
    const queryParams: unknown[] = [];
    let scopeWhere = '';
    let statusWhere = '';
    let searchWhere = '';

    if (role !== 'admin') {
      queryParams.push(authUser.id);
      scopeWhere = `and author_id = $${queryParams.length}`;
    }
    if (statusFilter) {
      queryParams.push(statusFilter);
      statusWhere = `and status = $${queryParams.length}::public.post_status`;
    }
    if (search) {
      queryParams.push(`%${search}%`);
      searchWhere = `and (title ilike $${queryParams.length} or summary ilike $${queryParams.length} or category::text ilike $${queryParams.length})`;
    }

    queryParams.push(limit);
    const limitParam = queryParams.length;
    queryParams.push(offset);
    const offsetParam = queryParams.length;

    const { rows } = await pool.query(
      `
      select
        count(*) over()::int as total_count,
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
      where deleted_at is null
      ${scopeWhere}
      ${statusWhere}
      ${searchWhere}
      order by coalesce(published_at, created_at) desc nulls last, created_at desc
      limit $${limitParam}
      offset $${offsetParam}
      `,
      queryParams,
    );

    const total = Number(rows[0]?.total_count || 0);
    const posts = rows.map(({ total_count, ...row }) => row);
    response.status(200).json({
      posts,
      role,
      total,
      limit,
      offset,
      hasMore: offset + posts.length < total,
    });
  } catch (error) {
    console.error('editorial-posts error', error);
    response.status(500).json({ posts: [], error: 'Falha ao carregar acervo editorial.' });
  }
}
