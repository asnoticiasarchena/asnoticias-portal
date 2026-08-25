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
    select post.slug, post.title, post.category, post.published_at
    from public.posts post
    where post.status = 'published'
      and post.deleted_at is null
      and post.category <> 'opiniao'::public.post_category
      and (post.published_at is null or post.published_at <= now())
  ),
  views as (
    select
      view_daily.post_slug,
      sum(view_daily.view_count)::bigint as views_count
    from public.post_view_daily view_daily
    cross join settings
    where view_daily.viewed_on >= ((now() at time zone 'Europe/Madrid')::date - (settings.days - 1))
    group by view_daily.post_slug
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
    left join views on views.post_slug = visible_posts.slug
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
