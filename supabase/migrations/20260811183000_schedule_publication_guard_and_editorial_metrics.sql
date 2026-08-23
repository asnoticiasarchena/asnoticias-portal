create table if not exists public.post_view_daily (
  id uuid primary key default gen_random_uuid(),
  post_id uuid references public.posts(id) on delete cascade,
  post_slug text not null,
  viewed_on date not null,
  view_count integer not null default 0 check (view_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (post_slug, viewed_on)
);

create index if not exists post_view_daily_viewed_on_idx
  on public.post_view_daily (viewed_on desc);

create index if not exists post_view_daily_post_slug_idx
  on public.post_view_daily (post_slug, viewed_on desc);

alter table public.post_view_daily enable row level security;

drop policy if exists "Editors read post view daily" on public.post_view_daily;
create policy "Editors read post view daily"
on public.post_view_daily
for select
to authenticated
using (public.current_user_is_editor());

create or replace function public.normalize_post_publication_status()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'published'::public.post_status then
    if new.published_at is null then
      new.published_at = now();
    elsif new.published_at > now() then
      new.status = 'scheduled'::public.post_status;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists posts_normalize_publication_status on public.posts;
create trigger posts_normalize_publication_status
before insert or update of status, published_at on public.posts
for each row execute function public.normalize_post_publication_status();

drop policy if exists "Public reads published posts" on public.posts;
create policy "Public reads published posts"
on public.posts
for select
to anon, authenticated
using (
  status = 'published'
  and deleted_at is null
  and (published_at is null or published_at <= now())
);

create or replace function public.get_published_posts_feed()
returns table (
  id uuid,
  legacy_id text,
  slug text,
  title text,
  subtitle text,
  summary text,
  content jsonb,
  category public.post_category,
  tags text[],
  image_url text,
  image_alt text,
  image_caption text,
  author_name text,
  author_id uuid,
  source_kind public.post_source_kind,
  status public.post_status,
  is_breaking boolean,
  is_featured boolean,
  published_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz,
  editorial_meta jsonb,
  is_premium_locked boolean,
  has_opinion_access boolean
)
language sql
security definer
set search_path = public
stable
as $$
  select
    post.id,
    post.legacy_id,
    post.slug,
    post.title,
    post.subtitle,
    post.summary,
    post.content,
    post.category,
    post.tags,
    post.image_url,
    post.image_alt,
    post.image_caption,
    post.author_name,
    post.author_id,
    post.source_kind,
    post.status,
    post.is_breaking,
    post.is_featured,
    post.published_at,
    post.created_at,
    post.updated_at,
    post.deleted_at,
    post.editorial_meta,
    false as is_premium_locked,
    true as has_opinion_access
  from public.posts post
  where post.status = 'published'
    and post.deleted_at is null
    and (post.published_at is null or post.published_at <= now())
  order by post.published_at desc nulls last, post.created_at desc;
$$;

grant execute on function public.get_published_posts_feed() to anon, authenticated;

create or replace function public.increment_post_view(p_slug text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  target_post public.posts%rowtype;
  view_day date := (now() at time zone 'America/Sao_Paulo')::date;
  total_views integer;
begin
  select *
  into target_post
  from public.posts post
  where post.slug = p_slug
    and post.status = 'published'::public.post_status
    and post.deleted_at is null
    and (post.published_at is null or post.published_at <= now())
  limit 1;

  if target_post.id is null then
    return 0;
  end if;

  insert into public.post_view_daily (post_id, post_slug, viewed_on, view_count)
  values (target_post.id, target_post.slug, view_day, 1)
  on conflict (post_slug, viewed_on)
  do update set
    view_count = public.post_view_daily.view_count + 1,
    post_id = excluded.post_id,
    updated_at = now();

  select coalesce(sum(view_count), 0)::integer
  into total_views
  from public.post_view_daily
  where post_slug = target_post.slug;

  return coalesce(total_views, 0);
end;
$$;

grant execute on function public.increment_post_view(text) to anon, authenticated;

create or replace function public.get_editorial_post_metrics()
returns table (
  post_slug text,
  views_count bigint,
  likes_count bigint,
  comments_count bigint
)
language plpgsql
security definer
set search_path = public
stable
as $$
begin
  if not public.current_user_is_editor() then
    raise exception 'not authorized';
  end if;

  return query
  select
    post.slug as post_slug,
    coalesce(view_totals.views_count, 0)::bigint as views_count,
    coalesce(like_totals.likes_count, 0)::bigint as likes_count,
    coalesce(comment_totals.comments_count, 0)::bigint as comments_count
  from public.posts post
  left join (
    select post_view_daily.post_slug, sum(post_view_daily.view_count)::bigint as views_count
    from public.post_view_daily
    group by post_view_daily.post_slug
  ) view_totals on view_totals.post_slug = post.slug
  left join (
    select post_likes.post_slug, count(*)::bigint as likes_count
    from public.post_likes
    group by post_likes.post_slug
  ) like_totals on like_totals.post_slug = post.slug
  left join (
    select post_comments.post_slug, count(*)::bigint as comments_count
    from public.post_comments
    where post_comments.status = 'active'
    group by post_comments.post_slug
  ) comment_totals on comment_totals.post_slug = post.slug
  where post.deleted_at is null;
end;
$$;

grant execute on function public.get_editorial_post_metrics() to authenticated;

create or replace function public.get_editorial_overview()
returns table (
  today_views bigint,
  week_views bigint,
  month_views bigint,
  total_views bigint,
  total_likes bigint,
  total_comments bigint,
  published_posts bigint,
  scheduled_posts bigint
)
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not public.current_user_is_editor() then
    raise exception 'not authorized';
  end if;

  return query
  select
    coalesce(sum(view_count) filter (where viewed_on = today), 0)::bigint as today_views,
    coalesce(sum(view_count) filter (where viewed_on >= today - 6), 0)::bigint as week_views,
    coalesce(sum(view_count) filter (where viewed_on >= date_trunc('month', today::timestamp)::date), 0)::bigint as month_views,
    coalesce(sum(view_count), 0)::bigint as total_views,
    (select count(*)::bigint from public.post_likes) as total_likes,
    (select count(*)::bigint from public.post_comments where status = 'active') as total_comments,
    (select count(*)::bigint from public.posts where status = 'published'::public.post_status and deleted_at is null and (published_at is null or published_at <= now())) as published_posts,
    (select count(*)::bigint from public.posts where status = 'scheduled'::public.post_status and deleted_at is null) as scheduled_posts
  from public.post_view_daily;
end;
$$;

grant execute on function public.get_editorial_overview() to authenticated;

create or replace function public.get_editorial_daily_views(p_days integer default 30)
returns table (
  viewed_on date,
  views bigint
)
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  safe_days integer := least(greatest(coalesce(p_days, 30), 1), 180);
begin
  if not public.current_user_is_editor() then
    raise exception 'not authorized';
  end if;

  return query
  with days as (
    select generate_series(today - (safe_days - 1), today, interval '1 day')::date as viewed_on
  )
  select
    days.viewed_on,
    coalesce(sum(post_view_daily.view_count), 0)::bigint as views
  from days
  left join public.post_view_daily on post_view_daily.viewed_on = days.viewed_on
  group by days.viewed_on
  order by days.viewed_on asc;
end;
$$;

grant execute on function public.get_editorial_daily_views(integer) to authenticated;
