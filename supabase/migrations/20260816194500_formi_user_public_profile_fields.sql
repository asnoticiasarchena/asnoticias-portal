alter table public.users
  add column if not exists bio text,
  add column if not exists website_url text,
  add column if not exists linkedin_url text,
  add column if not exists instagram_url text,
  add column if not exists x_url text,
  add column if not exists youtube_url text,
  add column if not exists public_email varchar(320);

create or replace function public.asnoticias_portal_uuid_or_null(value text)
returns uuid
language sql
immutable
as $$
  select case
    when value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then value::uuid
    else null::uuid
  end;
$$;

create or replace function public.asnoticias_portal_role_kind(value text)
returns text
language sql
immutable
as $$
  select case lower(replace(replace(coalesce(value, ''), '-', '_'), ' ', '_'))
    when 'admin' then 'editorial'
    when 'administrator' then 'editorial'
    when 'creative_partner' then 'editorial'
    when 'parceiro_criativo' then 'editorial'
    when 'collaborator' then 'editorial'
    when 'creative_director' then 'editorial'
    when 'editor' then 'editorial'
    when 'editor_convidado' then 'editorial'
    else 'reader'
  end;
$$;

create or replace function public.asnoticias_portal_job_title(app_role text, profession text)
returns text
language sql
immutable
as $$
  select coalesce(
    nullif(profession, ''),
    case lower(replace(replace(coalesce(app_role, ''), '-', '_'), ' ', '_'))
      when 'admin' then 'Administrador AS Noticias'
      when 'administrator' then 'Administrador AS Noticias'
      when 'creative_partner' then 'Colaborador AS Noticias'
      when 'parceiro_criativo' then 'Colaborador AS Noticias'
      when 'collaborator' then 'Editor convidado'
      when 'creative_director' then 'Editor convidado'
      when 'editor' then 'Editor convidado'
      when 'editor_convidado' then 'Editor convidado'
      else null::text
    end
  );
$$;

create or replace function public.get_public_comment_profiles(p_user_ids uuid[])
returns table (
  id uuid,
  display_name text,
  avatar_url text,
  account_kind text
)
language sql
security definer
set search_path = public
stable
as $$
  with requested as (
    select distinct unnest(coalesce(p_user_ids, '{}'::uuid[])) as id
    limit 100
  ),
  formi_users as (
    select
      requested.id,
      coalesce(nullif(app_user.name, ''), split_part(coalesce(app_user.email, 'Lector AS Noticias'), '@', 1)) as display_name,
      app_user.avatar_url,
      public.asnoticias_portal_role_kind(app_user.role::text) as account_kind
    from requested
    join public.users app_user on app_user.supabase_auth_id = requested.id::text
  ),
  editorial as (
    select
      profile.id,
      profile.display_name,
      profile.avatar_url,
      'editorial'::text as account_kind
    from public.editorial_profiles profile
    join requested on requested.id = profile.id
    where profile.active = true
      and not exists (select 1 from formi_users where formi_users.id = profile.id)
  ),
  readers as (
    select
      profile.id,
      coalesce(nullif(profile.display_name, ''), 'Lector AS Noticias') as display_name,
      profile.avatar_url,
      'reader'::text as account_kind
    from public.reader_profiles profile
    join requested on requested.id = profile.id
    where not exists (select 1 from formi_users where formi_users.id = profile.id)
      and not exists (select 1 from editorial where editorial.id = profile.id)
  )
  select * from formi_users
  union all
  select * from editorial
  union all
  select * from readers;
$$;

grant execute on function public.get_public_comment_profiles(uuid[]) to anon, authenticated;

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
      public.asnoticias_portal_uuid_or_null(app_user.supabase_auth_id) as id,
      app_user.username as slug,
      coalesce(nullif(app_user.name, ''), split_part(coalesce(app_user.email, 'Perfil AS Noticias'), '@', 1)) as display_name,
      app_user.avatar_url,
      public.asnoticias_portal_job_title(app_user.role::text, app_user.profession) as job_title,
      app_user.bio,
      app_user.website_url,
      app_user.linkedin_url,
      app_user.instagram_url,
      app_user.x_url,
      app_user.youtube_url,
      app_user.public_email::text,
      public.asnoticias_portal_role_kind(app_user.role::text) as account_kind
    from public.users app_user
    where app_user.supabase_auth_id is not null
      and (
        (p_slug is not null and app_user.username = p_slug)
        or (p_id is not null and app_user.supabase_auth_id = p_id::text)
      )
    limit 1
  )
  union all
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
      and not exists (
        select 1
        from public.users app_user
        where app_user.supabase_auth_id = profile.id::text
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
      and not exists (select 1 from public.users app_user where app_user.supabase_auth_id = profile.id::text)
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
  (
    select
      public.asnoticias_portal_uuid_or_null(app_user.supabase_auth_id) as id,
      app_user.username as slug,
      coalesce(nullif(app_user.name, ''), split_part(coalesce(app_user.email, 'Perfil AS Noticias'), '@', 1)) as display_name,
      app_user.avatar_url,
      public.asnoticias_portal_job_title(app_user.role::text, app_user.profession) as job_title,
      app_user.bio,
      app_user.website_url,
      app_user.linkedin_url,
      app_user.instagram_url,
      app_user.x_url,
      app_user.youtube_url,
      app_user.public_email::text
    from public.users app_user
    where app_user.supabase_auth_id is not null
      and public.asnoticias_portal_role_kind(app_user.role::text) = 'editorial'
      and (
        (p_slug is not null and app_user.username = p_slug)
        or (p_id is not null and app_user.supabase_auth_id = p_id::text)
      )
    limit 1
  )
  union all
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
      profile.public_email
    from public.editorial_profiles profile
    where profile.active = true
      and profile.slug is not null
      and (
        (p_slug is not null and profile.slug = p_slug)
        or (p_id is not null and profile.id = p_id)
      )
      and not exists (
        select 1
        from public.users app_user
        where app_user.supabase_auth_id = profile.id::text
      )
    limit 1
  )
  limit 1;
$$;

grant execute on function public.get_public_author_profile(text, uuid) to anon, authenticated;

