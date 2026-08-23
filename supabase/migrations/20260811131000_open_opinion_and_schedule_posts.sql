drop policy if exists "Public reads published posts" on public.posts;
create policy "Public reads published posts"
on public.posts
for select
to anon, authenticated
using (
  status = 'published'
  and deleted_at is null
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
  order by post.published_at desc nulls last, post.created_at desc;
$$;

grant execute on function public.get_published_posts_feed() to anon, authenticated;

create or replace function public.publish_due_scheduled_posts()
returns table (id uuid)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  update public.posts post
  set status = 'published'::public.post_status,
      published_at = coalesce(post.published_at, now()),
      updated_at = now()
  where post.status = 'scheduled'::public.post_status
    and post.deleted_at is null
    and post.published_at is not null
    and post.published_at <= now()
  returning post.id;
end;
$$;

grant execute on function public.publish_due_scheduled_posts() to authenticated;
