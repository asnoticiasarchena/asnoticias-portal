create or replace function public.normalized_post_image_url(p_image_url text)
returns text
language sql
immutable
as $$
  select nullif(
    lower(
      regexp_replace(
        split_part(split_part(btrim(coalesce(p_image_url, '')), '#', 1), '?', 1),
        '/+$',
        ''
      )
    ),
    ''
  );
$$;

grant execute on function public.normalized_post_image_url(text) to anon, authenticated;

alter table public.editorial_profiles
  add column if not exists invited_at timestamptz,
  add column if not exists invite_accepted_at timestamptz;

update public.editorial_profiles
set invite_accepted_at = coalesce(invite_accepted_at, updated_at, created_at),
    invited_at = coalesce(invited_at, created_at)
where role = 'admin'::public.editorial_role
  and active = true
  and invite_accepted_at is null;

update public.posts
set author_name = 'Redação'
where source_kind = 'automation'::public.post_source_kind
  and author_id is null
  and author_name = 'Redacción AS Noticias';

create or replace function public.prevent_duplicate_active_post_image()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  existing_title text;
begin
  if new.deleted_at is null
    and new.status in (
      'published'::public.post_status,
      'scheduled'::public.post_status,
      'pending_review'::public.post_status
    )
    and public.normalized_post_image_url(new.image_url) is not null
  then
    select post.title
      into existing_title
    from public.posts post
    where post.id <> new.id
      and post.deleted_at is null
      and post.status in (
        'published'::public.post_status,
        'scheduled'::public.post_status,
        'pending_review'::public.post_status
      )
      and public.normalized_post_image_url(post.image_url) = public.normalized_post_image_url(new.image_url)
    limit 1;

    if existing_title is not null then
      raise exception 'Cada post precisa de uma imagem exclusiva. Esta imagem já está em uso em "%".', existing_title;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists posts_prevent_duplicate_active_image on public.posts;
create trigger posts_prevent_duplicate_active_image
before insert or update of status, image_url, deleted_at on public.posts
for each row execute function public.prevent_duplicate_active_post_image();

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
    and public.post_image_url_is_publishable(post.image_url)
    and not exists (
      select 1
      from public.posts other
      where other.id <> post.id
        and other.deleted_at is null
        and other.status = 'published'::public.post_status
        and public.normalized_post_image_url(other.image_url) = public.normalized_post_image_url(post.image_url)
    )
  returning post.id;
end;
$$;

grant execute on function public.publish_due_scheduled_posts() to authenticated;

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
