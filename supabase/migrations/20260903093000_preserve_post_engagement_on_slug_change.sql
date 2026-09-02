create or replace function public.sync_post_engagement_slug()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  metric_row record;
  like_row record;
begin
  if old.slug is not distinct from new.slug then
    return new;
  end if;

  for metric_row in
    select
      viewed_on,
      sum(view_count)::integer as view_count,
      min(created_at) as created_at
    from public.post_view_daily
    where post_id = new.id
      and post_slug = old.slug
    group by viewed_on
  loop
    insert into public.post_view_daily (post_id, post_slug, viewed_on, view_count, created_at, updated_at)
    values (new.id, new.slug, metric_row.viewed_on, metric_row.view_count, metric_row.created_at, now())
    on conflict (post_slug, viewed_on)
    do update set
      view_count = public.post_view_daily.view_count + excluded.view_count,
      post_id = excluded.post_id,
      updated_at = now();
  end loop;

  delete from public.post_view_daily
  where post_id = new.id
    and post_slug = old.slug;

  update public.post_comments
  set post_slug = new.slug,
      updated_at = now()
  where post_slug = old.slug;

  for like_row in
    select id
    from public.post_likes
    where post_slug = old.slug
  loop
    begin
      update public.post_likes
      set post_slug = new.slug
      where id = like_row.id;
    exception when unique_violation then
      delete from public.post_likes
      where id = like_row.id;
    end;
  end loop;

  return new;
end;
$$;

drop trigger if exists posts_sync_post_engagement_slug on public.posts;
create trigger posts_sync_post_engagement_slug
after update of slug on public.posts
for each row
execute function public.sync_post_engagement_slug();

do $$
declare
  target_row record;
  metric_row record;
begin
  for target_row in
    select
      view_daily.post_id,
      view_daily.post_slug as old_slug,
      post.slug as new_slug
    from public.post_view_daily view_daily
    join public.posts post on post.id = view_daily.post_id
    where view_daily.post_slug is distinct from post.slug
    group by view_daily.post_id, view_daily.post_slug, post.slug
  loop
    for metric_row in
      select
        viewed_on,
        sum(view_count)::integer as view_count,
        min(created_at) as created_at
      from public.post_view_daily
      where post_id = target_row.post_id
        and post_slug = target_row.old_slug
      group by viewed_on
    loop
      insert into public.post_view_daily (post_id, post_slug, viewed_on, view_count, created_at, updated_at)
      values (target_row.post_id, target_row.new_slug, metric_row.viewed_on, metric_row.view_count, metric_row.created_at, now())
      on conflict (post_slug, viewed_on)
      do update set
        view_count = public.post_view_daily.view_count + excluded.view_count,
        post_id = excluded.post_id,
        updated_at = now();
    end loop;

    delete from public.post_view_daily
    where post_id = target_row.post_id
      and post_slug = target_row.old_slug;
  end loop;
end $$;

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
declare
  can_publish boolean := public.current_user_can_publish();
begin
  if not public.current_user_can_publish() then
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
    select
      coalesce(view_daily.post_id, slug_post.id) as post_id,
      sum(view_daily.view_count)::bigint as views_count
    from public.post_view_daily view_daily
    left join public.posts slug_post on slug_post.slug = view_daily.post_slug
    group by coalesce(view_daily.post_id, slug_post.id)
  ) view_totals on view_totals.post_id = post.id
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
  where post.deleted_at is null
    and can_publish;
end;
$$;

grant execute on function public.get_editorial_post_metrics() to authenticated, service_role;

create or replace function public.get_public_top_posts(
  p_days integer default 7,
  p_limit integer default 10
)
returns table (
  slug text,
  title text,
  category public.post_category,
  published_at timestamptz,
  views_count bigint,
  likes_count bigint,
  comments_count bigint,
  score bigint
)
language sql
security definer
set search_path = public
stable
as $$
  with settings as (
    select
      greatest(1, least(coalesce(p_days, 7), 90))::integer as days,
      greatest(1, least(coalesce(p_limit, 10), 20))::integer as row_limit
  ),
  visible_posts as (
    select post.id, post.slug, post.title, post.category, post.published_at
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
    select
      post_like.post_slug,
      count(*)::bigint as likes_count
    from public.post_likes post_like
    cross join settings
    where post_like.created_at >= now() - make_interval(days => settings.days)
    group by post_like.post_slug
  ),
  comments as (
    select
      post_comment.post_slug,
      count(*)::bigint as comments_count
    from public.post_comments post_comment
    cross join settings
    where post_comment.status = 'active'
      and post_comment.created_at >= now() - make_interval(days => settings.days)
    group by post_comment.post_slug
  ),
  ranked as (
    select
      visible_posts.slug,
      visible_posts.title,
      visible_posts.category,
      visible_posts.published_at,
      coalesce(views.views_count, 0)::bigint as views_count,
      coalesce(likes.likes_count, 0)::bigint as likes_count,
      coalesce(comments.comments_count, 0)::bigint as comments_count,
      (
        coalesce(views.views_count, 0)
        + coalesce(likes.likes_count, 0)
        + coalesce(comments.comments_count, 0)
      )::bigint as score
    from visible_posts
    left join views on views.post_id = visible_posts.id
    left join likes on likes.post_slug = visible_posts.slug
    left join comments on comments.post_slug = visible_posts.slug
  )
  select
    ranked.slug,
    ranked.title,
    ranked.category,
    ranked.published_at,
    ranked.views_count,
    ranked.likes_count,
    ranked.comments_count,
    ranked.score
  from ranked
  cross join settings
  where ranked.score > 0
  order by ranked.score desc, ranked.views_count desc, ranked.likes_count desc, ranked.comments_count desc, ranked.title asc
  limit (select row_limit from settings);
$$;

revoke execute on function public.get_public_top_posts(integer, integer) from public;
grant execute on function public.get_public_top_posts(integer, integer) to anon, authenticated;
grant execute on function public.get_public_top_posts(integer, integer) to service_role;
