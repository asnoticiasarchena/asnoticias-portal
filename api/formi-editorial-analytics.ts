import pg from 'pg';
import { createClient } from '@supabase/supabase-js';
import { pgPoolConfig } from './_database.js';
import { readEnv } from './_env.js';

const { Pool } = pg;

const databaseUrl = readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL');
const supabaseUrl = readEnv('VITE_PUBLIC_SUPABASE_URL', 'SUPABASE_URL');
const supabaseServiceRoleKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
const supabaseReadKey = supabaseServiceRoleKey || readEnv('VITE_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY');

const pool = databaseUrl
  ? new Pool({
      ...pgPoolConfig(databaseUrl),
      max: 2,
      idleTimeoutMillis: 5000,
      connectionTimeoutMillis: 8000,
    })
  : null;

function getBearerToken(request: { headers: Record<string, string | string[] | undefined> }) {
  const rawHeader = request.headers.authorization || request.headers.Authorization;
  const header = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  const match = String(header || '').match(/^Bearer\s+(.+)$/i);
  return match?.[1] || '';
}

function normalizeRole(value: unknown) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/-/g, '_');
}

function isAdminRole(value: unknown) {
  const role = normalizeRole(value);
  return role === 'admin' || role === 'administrator' || role === 'owner' || role === 'super_admin';
}

function clampDays(value: unknown) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 30;
  return Math.min(Math.max(Math.round(parsed), 1), 180);
}

function todayMadridDateKey() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const byType = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${byType.year}-${byType.month}-${byType.day}`;
}

function normalizeDateKey(value: unknown) {
  const raw = String(value || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : todayMadridDateKey();
}

async function getAuthUser(request) {
  if (!supabaseUrl || !supabaseReadKey) {
    return { errorStatus: 503, error: 'Configuração de autenticação ausente.' };
  }

  const token = getBearerToken(request);
  if (!token) return { errorStatus: 401, error: 'Sessão ausente.' };

  const supabase = createClient(supabaseUrl, supabaseReadKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return { errorStatus: 401, error: 'Sessão inválida.' };
  return { authUser: data.user };
}

async function findFormiUser(authUser) {
  const email = String(authUser.email || '').toLowerCase();
  const { rows } = await pool!.query(
    `
    select uid, email, role, supabase_auth_id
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

export default async function handler(request, response) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');

  if (!pool || !supabaseUrl || !supabaseReadKey) {
    response.status(503).json({ error: 'Configuração de analytics ausente.' });
    return;
  }

  if (request.method !== 'GET') {
    response.status(405).json({ error: 'Método não permitido.' });
    return;
  }

  const auth = await getAuthUser(request);
  if (!auth.authUser) {
    response.status(auth.errorStatus || 401).json({ error: auth.error || 'Sessão inválida.' });
    return;
  }

  try {
    const formiUser = await findFormiUser(auth.authUser);
    if (!isAdminRole(formiUser?.role)) {
      response.status(403).json({ error: 'Apenas administradores do AS Noticias podem ver analytics.' });
      return;
    }

    const days = clampDays(request.query?.days);
    const radarDate = normalizeDateKey(request.query?.radarDate);
    const [metrics, overview, dailyViews, adClickSources, suggestions] = await Promise.all([
      pool.query(`
        select
          post.slug as post_slug,
          coalesce(view_totals.views_count, 0)::bigint as views_count,
          coalesce(like_totals.likes_count, 0)::bigint as likes_count,
          coalesce(comment_totals.comments_count, 0)::bigint as comments_count
        from public.posts post
        left join (
          select post_slug, sum(view_count)::bigint as views_count
          from public.post_view_daily
          group by post_slug
        ) view_totals on view_totals.post_slug = post.slug
        left join (
          select post_slug, count(*)::bigint as likes_count
          from public.post_likes
          group by post_slug
        ) like_totals on like_totals.post_slug = post.slug
        left join (
          select post_slug, count(*)::bigint as comments_count
          from public.post_comments
          where status = 'active'
          group by post_slug
        ) comment_totals on comment_totals.post_slug = post.slug
        where post.deleted_at is null
      `),
      pool.query(`
        with today as (
          select (now() at time zone 'America/Sao_Paulo')::date as day
        )
        select
          (select coalesce(sum(view_count), 0)::bigint from public.post_view_daily where viewed_on = today.day) as today_views,
          (select coalesce(sum(view_count), 0)::bigint from public.post_view_daily where viewed_on >= today.day - 6) as week_views,
          (select coalesce(sum(view_count), 0)::bigint from public.post_view_daily where viewed_on >= today.day - 29) as month_views,
          (select coalesce(sum(view_count), 0)::bigint from public.post_view_daily) as total_views,
          (select count(*)::bigint from public.post_likes) as total_likes,
          (select count(*)::bigint from public.post_comments where status = 'active') as total_comments,
          (select count(*)::bigint from public.posts where status = 'published' and deleted_at is null and (published_at is null or published_at <= now())) as published_posts,
          (select count(*)::bigint from public.posts where status = 'scheduled' and deleted_at is null) as scheduled_posts,
          (select count(*)::bigint from public.ad_click_events where (created_at at time zone 'America/Sao_Paulo')::date = today.day) as today_ad_clicks,
          (select count(*)::bigint from public.ad_click_events where created_at >= now() - interval '7 days') as week_ad_clicks,
          (select count(*)::bigint from public.ad_click_events where created_at >= now() - interval '30 days') as month_ad_clicks,
          (select count(*)::bigint from public.ad_click_events) as total_ad_clicks
        from today
      `),
      pool.query(
        `
        with bounds as (
          select (now() at time zone 'America/Sao_Paulo')::date as today
        ),
        days as (
          select generate_series(bounds.today - ($1::int - 1), bounds.today, interval '1 day')::date as viewed_on
          from bounds
        )
        select
          days.viewed_on,
          coalesce(sum(post_view_daily.view_count), 0)::bigint as views
        from days
        left join public.post_view_daily on post_view_daily.viewed_on = days.viewed_on
        group by days.viewed_on
        order by days.viewed_on asc
        `,
        [days],
      ),
      pool.query(
        `
        select
          coalesce(nullif(source, ''), 'sem_origem') as source,
          count(*)::bigint as clicks
        from public.ad_click_events
        where created_at >= now() - ($1::int * interval '1 day')
        group by 1
        order by clicks desc, source asc
        limit 12
        `,
        [days],
      ),
      pool.query(
        `
        select
          id,
          title,
          summary,
          category,
          source_name,
          source_url,
          source_published_at,
          territory,
          score,
          status,
          generation_status,
          generation_started_at,
          generation_finished_at,
          generation_error,
          reason,
          tags,
          coalesce(is_favorite, false) as is_favorite,
          discovered_at,
          generated_post_id,
          generated_post.slug as generated_post_slug,
          generated_post.title as generated_post_title,
          generated_post.status::text as generated_post_status
        from public.editorial_suggestions suggestion
        left join public.posts generated_post
          on generated_post.id = suggestion.generated_post_id
          or generated_post.editorial_meta->>'generatedFromSuggestionId' = suggestion.id::text
        where source_published_at is not null
          and coalesce(nullif(territory, ''), 'Sin territorio') <> 'Sin territorio'
          and (
            (
              suggestion.status = 'new'
              and source_published_at >= (($1::date)::timestamp at time zone 'Europe/Madrid')
              and source_published_at < ((($1::date + 1)::timestamp) at time zone 'Europe/Madrid')
            )
            or (
              suggestion.generation_status in ('running', 'draft_ready', 'completed', 'failed')
              and (
                coalesce(suggestion.generation_started_at, suggestion.generation_finished_at, suggestion.updated_at, suggestion.discovered_at) >= now() - interval '7 days'
                or (
                  source_published_at >= (($1::date)::timestamp at time zone 'Europe/Madrid')
                  and source_published_at < ((($1::date + 1)::timestamp) at time zone 'Europe/Madrid')
                )
              )
            )
            or (
              generated_post.id is not null
              and coalesce(generated_post.published_at, generated_post.created_at) >= now() - interval '7 days'
            )
          )
        order by
          case when suggestion.generation_status = 'running' then 0 else 1 end,
          case when suggestion.status = 'new' then 0 else 1 end,
          score desc,
          discovered_at desc
        limit 30
        `,
        [radarDate],
      ).catch(() => ({ rows: [] })),
    ]);

    response.status(200).json({
      postMetrics: metrics.rows,
      overview: overview.rows[0] || null,
      dailyViews: dailyViews.rows,
      adClickSources: adClickSources.rows,
      suggestions: suggestions.rows,
    });
  } catch (error) {
    console.error('formi-editorial-analytics error', error);
    response.status(500).json({ error: 'Falha ao carregar analytics.' });
  }
}
