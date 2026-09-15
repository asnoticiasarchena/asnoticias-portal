create or replace function public.increment_post_view(p_slug text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  target_post public.posts%rowtype;
  view_day date := (now() at time zone 'Europe/Madrid')::date;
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

revoke execute on function public.increment_post_view(text) from public, anon, authenticated;
grant execute on function public.increment_post_view(text) to anon, authenticated, service_role;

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
  today date := (now() at time zone 'Europe/Madrid')::date;
  can_publish boolean := public.current_user_can_publish();
begin
  if not public.current_user_can_publish() then
    raise exception 'not authorized';
  end if;

  return query
  with scoped_posts as (
    select post.slug, post.status, post.published_at, post.deleted_at
    from public.posts post
    where post.deleted_at is null
      and can_publish
  ),
  scoped_views as (
    select view_daily.*
    from public.post_view_daily view_daily
    join scoped_posts post on post.slug = view_daily.post_slug
  )
  select
    coalesce(sum(view_count) filter (where viewed_on = today), 0)::bigint as today_views,
    coalesce(sum(view_count) filter (where viewed_on >= today - 6), 0)::bigint as week_views,
    coalesce(sum(view_count) filter (where viewed_on >= date_trunc('month', today::timestamp)::date), 0)::bigint as month_views,
    coalesce(sum(view_count), 0)::bigint as total_views,
    (
      select count(*)::bigint
      from public.post_likes like_row
      join scoped_posts post on post.slug = like_row.post_slug
    ) as total_likes,
    (
      select count(*)::bigint
      from public.post_comments comment_row
      join scoped_posts post on post.slug = comment_row.post_slug
      where comment_row.status = 'active'
    ) as total_comments,
    (
      select count(*)::bigint
      from scoped_posts
      where status = 'published'::public.post_status
        and (published_at is null or published_at <= now())
    ) as published_posts,
    (
      select count(*)::bigint
      from scoped_posts
      where status = 'scheduled'::public.post_status
    ) as scheduled_posts
  from scoped_views;
end;
$$;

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
  today date := (now() at time zone 'Europe/Madrid')::date;
  safe_days integer := least(greatest(coalesce(p_days, 30), 1), 180);
  can_publish boolean := public.current_user_can_publish();
begin
  if not public.current_user_can_publish() then
    raise exception 'not authorized';
  end if;

  return query
  with days as (
    select generate_series(today - (safe_days - 1), today, interval '1 day')::date as viewed_on
  ),
  scoped_posts as (
    select post.slug
    from public.posts post
    where post.deleted_at is null
      and can_publish
  )
  select
    days.viewed_on,
    coalesce(sum(post_view_daily.view_count), 0)::bigint as views
  from days
  left join public.post_view_daily
    on post_view_daily.viewed_on = days.viewed_on
   and exists (select 1 from scoped_posts post where post.slug = post_view_daily.post_slug)
  group by days.viewed_on
  order by days.viewed_on asc;
end;
$$;

revoke execute on function public.get_editorial_overview() from public, anon, authenticated;
revoke execute on function public.get_editorial_daily_views(integer) from public, anon, authenticated;
grant execute on function public.get_editorial_overview() to authenticated, service_role;
grant execute on function public.get_editorial_daily_views(integer) to authenticated, service_role;
