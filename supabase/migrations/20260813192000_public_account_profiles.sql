alter table public.reader_profiles
  add column if not exists slug text;

with prepared as (
  select
    id,
    nullif(
      trim(both '-' from regexp_replace(
        lower(translate(coalesce(nullif(display_name, ''), split_part(coalesce(email, id::text), '@', 1)), 'áàâãäåéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÅÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ', 'aaaaaaeeeeiiiiooooouuuucnAAAAAAEEEEIIIIOOOOOUUUUCN')),
        '[^a-z0-9]+',
        '-',
        'g'
      )),
      ''
    ) as base_slug,
    row_number() over (
      partition by nullif(
        trim(both '-' from regexp_replace(
          lower(translate(coalesce(nullif(display_name, ''), split_part(coalesce(email, id::text), '@', 1)), 'áàâãäåéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÅÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ', 'aaaaaaeeeeiiiiooooouuuucnAAAAAAEEEEIIIIOOOOOUUUUCN')),
          '[^a-z0-9]+',
          '-',
          'g'
        )),
        ''
      )
      order by created_at, id
    ) as slug_rank
  from public.reader_profiles
  where slug is null
)
update public.reader_profiles profile
set slug = coalesce(prepared.base_slug, 'perfil') || case when prepared.slug_rank > 1 then '-' || prepared.slug_rank::text else '' end
from prepared
where profile.id = prepared.id;

create unique index if not exists reader_profiles_slug_unique_idx
  on public.reader_profiles (slug)
  where slug is not null;

create or replace function public.get_public_account_profile(p_slug text default null, p_id uuid default null)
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
  public_email text,
  account_kind text
)
language sql
security definer
set search_path = public
stable
as $$
  (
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
      profile.public_email,
      'editorial'::text as account_kind
    from public.editorial_profiles profile
    where profile.active = true
      and profile.slug is not null
      and (
        (p_slug is not null and profile.slug = p_slug)
        or (p_id is not null and profile.id = p_id)
      )
    limit 1
  )
  union all
  (
    select
      profile.id,
      profile.slug,
      coalesce(profile.display_name, split_part(coalesce(profile.email, 'Lector AS Noticias'), '@', 1)) as display_name,
      profile.avatar_url,
      null::text as job_title,
      profile.bio,
      profile.website_url,
      profile.linkedin_url,
      profile.instagram_url,
      profile.x_url,
      profile.youtube_url,
      null::text as public_email,
      'reader'::text as account_kind
    from public.reader_profiles profile
    where profile.slug is not null
      and (
        (p_slug is not null and profile.slug = p_slug)
        or (p_id is not null and profile.id = p_id)
      )
      and not exists (
        select 1
        from public.editorial_profiles editorial
        where editorial.id = profile.id
          and editorial.active = true
          and editorial.slug is not null
      )
    limit 1
  )
  limit 1;
$$;

grant execute on function public.get_public_account_profile(text, uuid) to anon, authenticated;

create or replace function public.get_public_account_interactions(p_profile_id uuid)
returns table (
  interaction_type text,
  post_slug text,
  body text,
  created_at timestamptz
)
language sql
security definer
set search_path = public
stable
as $$
  select
    'comment'::text as interaction_type,
    comment.post_slug,
    comment.body,
    comment.created_at
  from public.post_comments comment
  where comment.user_id = p_profile_id
    and comment.status = 'active'

  union all

  select
    'like'::text as interaction_type,
    post_like.post_slug,
    null::text as body,
    post_like.created_at
  from public.post_likes post_like
  where post_like.user_id = p_profile_id

  order by created_at desc
  limit 50;
$$;

grant execute on function public.get_public_account_interactions(uuid) to anon, authenticated;
