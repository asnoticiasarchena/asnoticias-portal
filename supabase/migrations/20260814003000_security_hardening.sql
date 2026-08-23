create extension if not exists pgcrypto;

drop policy if exists "Readers view profiles" on public.reader_profiles;
drop policy if exists "Readers read own profile" on public.reader_profiles;
create policy "Readers read own profile"
on public.reader_profiles
for select
to authenticated
using (id = auth.uid());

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
  editorial as (
    select
      profile.id,
      profile.display_name,
      profile.avatar_url,
      'editorial'::text as account_kind
    from public.editorial_profiles profile
    join requested on requested.id = profile.id
    where profile.active = true
  ),
  readers as (
    select
      profile.id,
      coalesce(nullif(profile.display_name, ''), 'Lector AS Noticias') as display_name,
      profile.avatar_url,
      'reader'::text as account_kind
    from public.reader_profiles profile
    join requested on requested.id = profile.id
    where not exists (
      select 1
      from editorial
      where editorial.id = profile.id
    )
  )
  select * from editorial
  union all
  select * from readers;
$$;

grant execute on function public.get_public_comment_profiles(uuid[]) to anon, authenticated;

create or replace function public.prevent_editorial_profile_privilege_mutation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() = 'service_role' then
    return new;
  end if;

  if new.id is distinct from old.id
    or new.email is distinct from old.email
    or new.role is distinct from old.role
    or new.active is distinct from old.active
    or new.invited_at is distinct from old.invited_at
    or new.invite_accepted_at is distinct from old.invite_accepted_at
  then
    raise exception 'Campos protegidos do acesso editorial só podem ser alterados por função segura.';
  end if;

  return new;
end;
$$;

drop trigger if exists editorial_profiles_prevent_privilege_mutation on public.editorial_profiles;
create trigger editorial_profiles_prevent_privilege_mutation
before update on public.editorial_profiles
for each row
execute function public.prevent_editorial_profile_privilege_mutation();

do $$ begin
  alter table public.reader_profiles
    add constraint reader_profiles_bio_length_chk
    check (bio is null or char_length(bio) <= 300)
    not valid;
exception when duplicate_object then null;
end $$;

create table if not exists public.reader_signup_attempts (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  ip_hash text,
  success boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists reader_signup_attempts_email_created_idx
  on public.reader_signup_attempts(email, created_at desc);

create index if not exists reader_signup_attempts_ip_created_idx
  on public.reader_signup_attempts(ip_hash, created_at desc)
  where ip_hash is not null;

alter table public.reader_signup_attempts enable row level security;
