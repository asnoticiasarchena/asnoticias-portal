import pg from 'pg';
import { createClient } from '@supabase/supabase-js';
import { pgPoolConfig } from '../_database.js';
import { readEnv } from '../_env.js';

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

const supabaseAdmin = supabaseUrl && supabaseReadKey
  ? createClient(supabaseUrl, supabaseReadKey, {
      auth: { persistSession: false, autoRefreshToken: false },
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

function shouldLoadAllSuggestions(value: unknown) {
  return String(value || '').trim().toLowerCase() === 'all';
}

function parseRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
    } catch {
      return {};
    }
  }
  return {};
}

function isEmailAlertSuggestion(suggestion: Record<string, unknown>) {
  const options = parseRecord(suggestion.generation_options);
  const tags = Array.isArray(suggestion.tags) ? suggestion.tags : [];
  const markerText = [
    options.trigger,
    options.source,
    options.sourceLabel,
    suggestion.source_name,
    suggestion.source_url,
    suggestion.reason,
    ...tags,
  ].map((value) => String(value || '').trim().toLowerCase()).join(' ');

  return options.trigger === 'email_arrival'
    || /email[_\s-]?alert|google[_\s-]?alert|google alerts|alerta de google|alerta do google/.test(markerText);
}

function madridDateKeyFromIso(value: unknown) {
  const timestamp = typeof value === 'number'
    ? value
    : new Date(String(value || '')).getTime();
  if (!Number.isFinite(timestamp)) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(timestamp));
  const byType = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${byType.year}-${byType.month}-${byType.day}`;
}

function toTime(value: unknown) {
  const timestamp = new Date(String(value || '')).getTime();
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function editorialSuggestionActivityTime(suggestion: Record<string, unknown>) {
  return Math.max(
    toTime(suggestion.source_published_at),
    toTime(suggestion.discovered_at),
    toTime(suggestion.updated_at),
    toTime(suggestion.generation_started_at),
    toTime(suggestion.generation_finished_at),
    Number(suggestion.generated_post_time || 0),
  );
}

async function expireStaleEditorialSuggestionGenerations() {
  if (!pool) return;
  try {
    await pool.query(`
      update public.editorial_suggestions
      set generation_status = 'failed',
          generation_finished_at = now(),
          generation_error = 'generation_timeout_stale_running',
          reason = concat(
            coalesce(reason, ''),
            case when coalesce(reason, '') = '' then '' else E'\n' end,
            'Generación marcada como fallida automáticamente: permaneció en curso durante más de 30 minutos sin crear contenido.'
          ),
          updated_at = now()
      where generation_status = 'running'
        and generated_post_id is null
        and generation_started_at is not null
        and generation_started_at < now() - interval '30 minutes'
    `);
  } catch (error) {
    console.error('asnoticias-editorial-analytics stale generation cleanup error', error);
  }
}

async function loadEditorialSuggestions(radarDate: string, options: { includeHistory?: boolean } = {}) {
  if (!supabaseAdmin) return [];

  const { data: suggestions, error } = await supabaseAdmin
    .from('editorial_suggestions')
    .select(`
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
      is_favorite,
      discovered_at,
      updated_at,
      generated_post_id,
      generation_options,
      content_kind,
      attachment_urls,
      attachment_names,
      attachment_kinds,
      generated_reel_url,
      generated_reel_provider_url,
      generated_reel_provider_id
    `)
    .neq('territory', 'Sin territorio')
    .order('discovered_at', { ascending: false })
    .limit(options.includeHistory ? 2000 : 1000);

  if (error) {
    console.error('asnoticias-editorial-analytics suggestions error', error);
    throw error;
  }

  const generatedPostIds = Array.from(new Set(
    (suggestions || [])
      .map((suggestion) => String(suggestion.generated_post_id || ''))
      .filter(Boolean),
  ));

  const generatedPostsById = new Map<string, any>();
  if (generatedPostIds.length) {
    const { data: generatedPosts, error: postsError } = await supabaseAdmin
      .from('posts')
      .select('id, slug, title, status, created_at, published_at')
      .in('id', generatedPostIds);
    if (postsError) {
      console.error('asnoticias-editorial-analytics generated posts error', postsError);
    } else {
      for (const post of generatedPosts || []) {
        generatedPostsById.set(String(post.id), post);
      }
    }
  }

  return (suggestions || [])
    .map((suggestion) => {
      const generatedPost = generatedPostsById.get(String(suggestion.generated_post_id || '')) || null;
      return {
        ...suggestion,
        generated_post_slug: generatedPost?.slug || '',
        generated_post_title: generatedPost?.title || '',
        generated_post_status: generatedPost?.status || '',
        generated_post_time: generatedPost ? toTime(generatedPost.published_at || generatedPost.created_at) : 0,
      };
    })
    .filter((suggestion) => {
      if (isEmailAlertSuggestion(suggestion)) return false;
      const territory = String(suggestion.territory || '').trim();
      const hasGeneratedReel = Boolean(String(suggestion.generated_reel_url || '').trim());
      if ((!territory || territory === 'Sin territorio') && !hasGeneratedReel) return false;
      if (options.includeHistory) {
        return String(suggestion.status || '').toLowerCase() !== 'archived';
      }

      const sourceDateKey = madridDateKeyFromIso(suggestion.source_published_at);
      const visibleDateMatches = sourceDateKey
        ? sourceDateKey === radarDate
        : madridDateKeyFromIso(suggestion.discovered_at) === radarDate;
      if (!visibleDateMatches) return false;
      if (hasGeneratedReel) return true;
      if (suggestion.status === 'new') return true;

      const generationStatus = String(suggestion.generation_status || 'idle');
      if (['running', 'draft_ready', 'completed', 'failed'].includes(generationStatus)) {
        return true;
      }

      return Boolean(suggestion.generated_post_time);
    })
    .sort((a, b) => {
      const timeDiff = editorialSuggestionActivityTime(b) - editorialSuggestionActivityTime(a);
      if (timeDiff) return timeDiff;
      const scoreDiff = Number(b.score || 0) - Number(a.score || 0);
      if (scoreDiff) return scoreDiff;
      return String(a.title || '').localeCompare(String(b.title || ''), 'es-ES', { sensitivity: 'base' });
    });
}

async function loadEditorialSuggestionById(suggestionId: string) {
  if (!supabaseAdmin) return null;

  const { data: suggestion, error } = await supabaseAdmin
    .from('editorial_suggestions')
    .select(`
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
      is_favorite,
      discovered_at,
      updated_at,
      generated_post_id
      ,generation_options
      ,content_kind
      ,attachment_urls
      ,attachment_names
      ,attachment_kinds
      ,generated_reel_url
      ,generated_reel_provider_url
      ,generated_reel_provider_id
    `)
    .eq('id', suggestionId)
    .maybeSingle();

  if (error) {
    console.error('asnoticias-editorial-analytics single suggestion error', error);
    throw error;
  }
  if (!suggestion) return null;

  let generatedPost: any = null;
  if (suggestion.generated_post_id) {
    const { data: post, error: postError } = await supabaseAdmin
      .from('posts')
      .select('id, slug, title, status, created_at, published_at')
      .eq('id', suggestion.generated_post_id)
      .maybeSingle();
    if (postError) {
      console.error('asnoticias-editorial-analytics single generated post error', postError);
    } else {
      generatedPost = post;
    }
  }

  return {
    ...suggestion,
    generated_post_slug: generatedPost?.slug || '',
    generated_post_title: generatedPost?.title || '',
    generated_post_status: generatedPost?.status || '',
    generated_post_time: generatedPost ? toTime(generatedPost.published_at || generatedPost.created_at) : 0,
  };
}

async function loadPublicNewsSuggestions() {
  if (!supabaseAdmin) return [];
  const { data, error } = await supabaseAdmin
    .from('public_news_suggestions')
    .select(`
      id,
      name,
      contact,
      reference_url,
      message,
      attachment_urls,
      attachment_names,
      attachment_kinds,
      is_anonymous,
      status,
      editorial_suggestion_id,
      published_post_id,
      reviewed_at,
      notified_received_at,
      notified_published_at,
      created_at,
      updated_at
    `)
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) {
    console.error('asnoticias-editorial-analytics public suggestions error', error);
    throw error;
  }
  const postIds = Array.from(new Set((data || []).map((item) => String(item.published_post_id || '')).filter(Boolean)));
  const postsById = new Map<string, any>();
  if (postIds.length) {
    const { data: posts } = await supabaseAdmin
      .from('posts')
      .select('id, slug, title, status')
      .in('id', postIds);
    for (const post of posts || []) postsById.set(String(post.id), post);
  }
  return (data || []).map((item) => {
    const post = postsById.get(String(item.published_post_id || ''));
    return {
      ...item,
      published_post_slug: post?.slug || '',
      published_post_title: post?.title || '',
      published_post_status: post?.status || '',
    };
  });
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

async function findAsNoticiasUser(authUser) {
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
    const editorialUser = await findAsNoticiasUser(auth.authUser);
    if (!isAdminRole(editorialUser?.role)) {
      response.status(403).json({ error: 'Apenas administradores do AS Noticias podem ver analytics.' });
      return;
    }

    const suggestionId = String(request.query?.suggestionId || request.query?.suggestion_id || '').trim();
    if (/^[0-9a-f-]{36}$/i.test(suggestionId)) {
      const suggestion = await loadEditorialSuggestionById(suggestionId);
      response.status(200).json({ suggestion });
      return;
    }

    const days = clampDays(request.query?.days);
    const radarDate = normalizeDateKey(request.query?.radarDate);
    const includeSuggestionHistory = shouldLoadAllSuggestions(request.query?.suggestionScope);
    await expireStaleEditorialSuggestionGenerations();
    const [metrics, overview, dailyViews, topPosts, categoryPerformance, statusBreakdown, accountTypes, adClickSources, suggestions, publicSuggestions] = await Promise.all([
      pool.query(`
        select
          post.slug as post_slug,
          coalesce(view_totals.views_count, 0)::bigint as views_count,
          coalesce(like_totals.likes_count, 0)::bigint as likes_count,
          coalesce(comment_totals.comments_count, 0)::bigint as comments_count
        from public.posts post
        left join (
          select
            coalesce(view_daily.post_id, slug_post.id) as post_id,
            sum(view_daily.view_count)::bigint as views_count
          from public.post_view_daily view_daily
          left join public.posts slug_post on slug_post.slug = view_daily.post_slug
          group by coalesce(view_daily.post_id, slug_post.id)
        ) view_totals on view_totals.post_id = post.id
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
          select (now() at time zone 'Europe/Madrid')::date as day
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
          (select count(*)::bigint from public.ad_click_events where (created_at at time zone 'Europe/Madrid')::date = today.day) as today_ad_clicks,
          (select count(*)::bigint from public.ad_click_events where created_at >= now() - interval '7 days') as week_ad_clicks,
          (select count(*)::bigint from public.ad_click_events where created_at >= now() - interval '30 days') as month_ad_clicks,
          (select count(*)::bigint from public.ad_click_events) as total_ad_clicks,
          (select count(*)::bigint from public.reader_profiles where (created_at at time zone 'Europe/Madrid')::date = today.day) as reader_accounts_today,
          (select count(*)::bigint from public.reader_profiles where created_at >= now() - interval '7 days') as reader_accounts_week,
          (select count(*)::bigint from public.reader_profiles where created_at >= now() - interval '30 days') as reader_accounts_month,
          (select count(*)::bigint from public.reader_profiles) as reader_accounts_total,
          (select count(*)::bigint from public.editorial_profiles) as editorial_accounts_total,
          (select count(*)::bigint from public.editorial_profiles where active = true) as editorial_accounts_active,
          (select count(*)::bigint from public.newsletter_subscribers where (created_at at time zone 'Europe/Madrid')::date = today.day) as newsletter_today,
          (select count(*)::bigint from public.newsletter_subscribers where created_at >= now() - interval '7 days') as newsletter_week,
          (select count(*)::bigint from public.newsletter_subscribers where created_at >= now() - interval '30 days') as newsletter_month,
          (select count(*)::bigint from public.newsletter_subscribers where status = 'active') as newsletter_active,
          (select count(*)::bigint from public.newsletter_subscribers) as newsletter_total,
          (select count(*)::bigint from public.newsletter_subscribers where status = 'unsubscribed') as newsletter_unsubscribed,
          (select count(*)::bigint from public.push_subscriptions where (created_at at time zone 'Europe/Madrid')::date = today.day) as push_today,
          (select count(*)::bigint from public.push_subscriptions where created_at >= now() - interval '7 days') as push_week,
          (select count(*)::bigint from public.push_subscriptions where created_at >= now() - interval '30 days') as push_month,
          (select count(*)::bigint from public.push_subscriptions where status = 'active') as push_active,
          (select count(*)::bigint from public.push_subscriptions) as push_total
        from today
      `),
      pool.query(
        `
        with bounds as (
          select (now() at time zone 'Europe/Madrid')::date as today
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
      pool.query('select * from public.get_public_top_posts($1::integer, 10)', [days]),
      pool.query(
        `
        with settings as (
          select greatest(1, least($1::int, 180))::integer as days
        ),
        visible_posts as (
          select post.id, post.slug, post.category
          from public.posts post
          where post.status = 'published'
            and post.deleted_at is null
            and post.category <> 'opiniao'::public.post_category
            and (post.published_at is null or post.published_at <= now())
        ),
        views as (
          select
            coalesce(view_daily.post_id, slug_post.id) as post_id,
            sum(view_daily.view_count)::bigint as views_count
          from public.post_view_daily view_daily
          left join public.posts slug_post on slug_post.slug = view_daily.post_slug
          cross join settings
          where view_daily.viewed_on >= ((now() at time zone 'Europe/Madrid')::date - (settings.days - 1))
          group by coalesce(view_daily.post_id, slug_post.id)
        ),
        likes as (
          select post_like.post_slug, count(*)::bigint as likes_count
          from public.post_likes post_like
          cross join settings
          where post_like.created_at >= now() - make_interval(days => settings.days)
          group by post_like.post_slug
        ),
        comments as (
          select post_comment.post_slug, count(*)::bigint as comments_count
          from public.post_comments post_comment
          cross join settings
          where post_comment.status = 'active'
            and post_comment.created_at >= now() - make_interval(days => settings.days)
          group by post_comment.post_slug
        )
        select
          visible_posts.category,
          count(*)::bigint as posts,
          coalesce(sum(views.views_count), 0)::bigint as views,
          coalesce(sum(likes.likes_count), 0)::bigint as likes,
          coalesce(sum(comments.comments_count), 0)::bigint as comments
        from visible_posts
        left join views on views.post_id = visible_posts.id
        left join likes on likes.post_slug = visible_posts.slug
        left join comments on comments.post_slug = visible_posts.slug
        group by visible_posts.category
        order by views desc, likes desc, comments desc, posts desc, visible_posts.category asc
        `,
        [days],
      ),
      pool.query(`
        select status, count(*)::bigint as count
        from public.posts
        where deleted_at is null
        group by status
        order by
          case status
            when 'published' then 1
            when 'scheduled' then 2
            when 'pending_review' then 3
            when 'draft' then 4
            when 'rejected' then 5
            when 'archived' then 6
            when 'cancelled' then 7
            else 99
          end,
          status asc
      `),
      pool.query(`
        select label, total
        from (
          select 'Lectores'::text as label, count(*)::bigint as total, 1 as sort_order
          from public.reader_profiles
          union all
          select 'Equipo activo'::text as label, count(*)::bigint as total, 2 as sort_order
          from public.editorial_profiles
          where active = true
          union all
          select 'Administradores'::text as label, count(*)::bigint as total, 3 as sort_order
          from public.editorial_profiles
          where active = true and lower(role::text) in ('admin', 'administrator', 'owner', 'super_admin')
          union all
          select 'Colaboradores'::text as label, count(*)::bigint as total, 4 as sort_order
          from public.editorial_profiles
          where active = true and lower(role::text) not in ('admin', 'administrator', 'owner', 'super_admin')
          union all
          select 'Equipo inactivo'::text as label, count(*)::bigint as total, 5 as sort_order
          from public.editorial_profiles
          where active = false
        ) account_types
        where total > 0
        order by sort_order asc
      `),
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
      loadEditorialSuggestions(radarDate, { includeHistory: includeSuggestionHistory }),
      loadPublicNewsSuggestions(),
    ]);

    response.status(200).json({
      postMetrics: metrics.rows,
      overview: overview.rows[0] || null,
      dailyViews: dailyViews.rows,
      topPosts: topPosts.rows,
      categoryPerformance: categoryPerformance.rows,
      statusBreakdown: statusBreakdown.rows,
      adClickSources: adClickSources.rows,
      accountTypes: accountTypes.rows,
      suggestions,
      publicSuggestions,
    });
  } catch (error) {
    console.error('asnoticias-editorial-analytics error', error);
    response.status(500).json({ error: 'Falha ao carregar analytics.' });
  }
}
