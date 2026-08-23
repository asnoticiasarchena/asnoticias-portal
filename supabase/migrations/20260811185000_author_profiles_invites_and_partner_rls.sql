alter table public.editorial_profiles
  add column if not exists slug text,
  add column if not exists avatar_url text,
  add column if not exists job_title text,
  add column if not exists bio text,
  add column if not exists website_url text,
  add column if not exists linkedin_url text,
  add column if not exists instagram_url text,
  add column if not exists x_url text,
  add column if not exists youtube_url text,
  add column if not exists public_email text;

create unique index if not exists editorial_profiles_slug_unique_idx
  on public.editorial_profiles (slug)
  where slug is not null;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'editorial-avatars',
  'editorial-avatars',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public reads editorial avatars" on storage.objects;
create policy "Public reads editorial avatars"
on storage.objects
for select
to anon, authenticated
using (bucket_id = 'editorial-avatars');

drop policy if exists "Editorial users upload own avatar" on storage.objects;
create policy "Editorial users upload own avatar"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'editorial-avatars'
  and public.current_user_is_editor()
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Editorial users update own avatar" on storage.objects;
create policy "Editorial users update own avatar"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'editorial-avatars'
  and public.current_user_is_editor()
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'editorial-avatars'
  and public.current_user_is_editor()
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Editorial users delete own avatar" on storage.objects;
create policy "Editorial users delete own avatar"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'editorial-avatars'
  and public.current_user_is_editor()
  and (storage.foldername(name))[1] = auth.uid()::text
);

update public.editorial_profiles profile
set
  slug = coalesce(
    profile.slug,
    lower(regexp_replace(regexp_replace(profile.display_name, '[^a-zA-Z0-9 ]', '', 'g'), '\s+', '-', 'g'))
  ),
  job_title = coalesce(
    profile.job_title,
    case when profile.role = 'admin'::public.editorial_role then 'Editor-chefe' else 'Colunista AS Noticias' end
  )
where profile.slug is null
   or profile.job_title is null;

create or replace function public.current_editorial_role()
returns public.editorial_role
language sql
security definer
set search_path = public
stable
as $$
  select profile.role
  from public.editorial_profiles profile
  where profile.id = auth.uid()
    and profile.active = true
  limit 1;
$$;

create or replace function public.current_user_is_editor()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.editorial_profiles profile
    where profile.id = auth.uid()
      and profile.active = true
  );
$$;

create or replace function public.current_user_can_publish()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.editorial_profiles profile
    where profile.id = auth.uid()
      and profile.active = true
      and profile.role = 'admin'::public.editorial_role
  );
$$;

create or replace function public.current_user_is_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.editorial_profiles profile
    where profile.id = auth.uid()
      and profile.active = true
      and profile.role = 'admin'::public.editorial_role
  );
$$;

drop policy if exists "Editors read own profile" on public.editorial_profiles;
drop policy if exists "Editorial profiles read access" on public.editorial_profiles;
create policy "Editorial profiles read access"
on public.editorial_profiles
for select
to authenticated
using (
  id = auth.uid()
  or public.current_user_can_publish()
);

drop policy if exists "Editorial profiles update own" on public.editorial_profiles;
create policy "Editorial profiles update own"
on public.editorial_profiles
for update
to authenticated
using (id = auth.uid() or public.current_user_is_admin())
with check (id = auth.uid() or public.current_user_is_admin());

drop policy if exists "Admins insert editorial profiles" on public.editorial_profiles;
create policy "Admins insert editorial profiles"
on public.editorial_profiles
for insert
to authenticated
with check (public.current_user_is_admin());

drop policy if exists "Editors read all posts" on public.posts;
drop policy if exists "Editorial read posts by role" on public.posts;
create policy "Editorial read posts by role"
on public.posts
for select
to authenticated
using (
  public.current_user_can_publish()
  or (
    public.current_editorial_role() in ('partner'::public.editorial_role, 'editor'::public.editorial_role)
    and author_id = auth.uid()
  )
);

drop policy if exists "Editors insert posts" on public.posts;
drop policy if exists "Editorial insert posts by role" on public.posts;
create policy "Editorial insert posts by role"
on public.posts
for insert
to authenticated
with check (
  public.current_user_can_publish()
  or (
    public.current_editorial_role() in ('partner'::public.editorial_role, 'editor'::public.editorial_role)
    and author_id = auth.uid()
    and status in ('draft'::public.post_status, 'pending_review'::public.post_status)
  )
);

drop policy if exists "Editors update posts" on public.posts;
drop policy if exists "Editorial update posts by role" on public.posts;
create policy "Editorial update posts by role"
on public.posts
for update
to authenticated
using (
  public.current_user_can_publish()
  or (
    public.current_editorial_role() in ('partner'::public.editorial_role, 'editor'::public.editorial_role)
    and author_id = auth.uid()
    and status in ('draft'::public.post_status, 'pending_review'::public.post_status, 'rejected'::public.post_status, 'cancelled'::public.post_status)
  )
)
with check (
  public.current_user_can_publish()
  or (
    public.current_editorial_role() in ('partner'::public.editorial_role, 'editor'::public.editorial_role)
    and author_id = auth.uid()
    and status in ('draft'::public.post_status, 'pending_review'::public.post_status, 'cancelled'::public.post_status)
  )
);

drop policy if exists "Editors delete posts" on public.posts;
drop policy if exists "Editorial delete posts by role" on public.posts;
create policy "Editorial delete posts by role"
on public.posts
for delete
to authenticated
using (public.current_user_can_publish());

drop policy if exists "Editors read post view daily" on public.post_view_daily;
drop policy if exists "Editorial reads post view daily by role" on public.post_view_daily;
create policy "Editorial reads post view daily by role"
on public.post_view_daily
for select
to authenticated
using (public.current_user_can_publish());

create or replace function public.get_public_author_profile(p_slug text default null, p_id uuid default null)
returns table (
  id uuid,
  slug text,
  display_name text,
  avatar_url text,
  job_title text,
  bio text,
  website_url text,
  linkedin_url text,
  instagram_url text,
  x_url text,
  youtube_url text,
  public_email text
)
language sql
security definer
set search_path = public
stable
as $$
  select
    profile.id,
    profile.slug,
    profile.display_name,
    profile.avatar_url,
    profile.job_title,
    profile.bio,
    profile.website_url,
    profile.linkedin_url,
    profile.instagram_url,
    profile.x_url,
    profile.youtube_url,
    profile.public_email
  from public.editorial_profiles profile
  where profile.active = true
    and profile.slug is not null
    and (
      (p_slug is not null and profile.slug = p_slug)
      or (p_id is not null and profile.id = p_id)
    )
  limit 1;
$$;

grant execute on function public.get_public_author_profile(text, uuid) to anon, authenticated;

create or replace function public.get_public_author_posts(p_author_id uuid)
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
  where post.author_id = p_author_id
    and post.status = 'published'::public.post_status
    and post.deleted_at is null
    and (post.published_at is null or post.published_at <= now())
  order by post.published_at desc nulls last, post.created_at desc;
$$;

grant execute on function public.get_public_author_posts(uuid) to anon, authenticated;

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
  where post.deleted_at is null
    and can_publish;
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

grant execute on function public.get_editorial_daily_views(integer) to authenticated;
