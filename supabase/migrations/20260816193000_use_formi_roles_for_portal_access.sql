create or replace function public.current_asnoticias_portal_role_text()
returns text
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  formi_role text;
  portal_role text;
  auth_email text;
begin
  auth_email := lower(coalesce(auth.jwt() ->> 'email', ''));

  if to_regclass('public.users') is not null then
    execute
      'select role::text
         from public.users
        where supabase_auth_id = $1
           or lower(coalesce(email, '''')) = $2
        order by case when supabase_auth_id = $1 then 0 else 1 end
        limit 1'
      into formi_role
      using auth.uid()::text, auth_email;
  end if;

  formi_role := lower(replace(replace(coalesce(
    formi_role,
    auth.jwt() -> 'app_metadata' ->> 'formi_role',
    auth.jwt() -> 'app_metadata' ->> 'portal_role',
    auth.jwt() -> 'app_metadata' ->> 'role',
    ''
  ), '-', '_'), ' ', '_'));

  portal_role := case
    when formi_role in ('admin', 'administrator', 'owner', 'super_admin') then 'admin'
    when formi_role in ('creative_partner', 'parceiro_criativo', 'parceiro', 'partner', 'partner_editorial', 'parceiro_editorial') then 'partner'
    when formi_role in ('collaborator', 'creative_director', 'editor', 'editor_convidado', 'guest_editor', 'redator') then 'editor'
    else null
  end;

  return portal_role;
end;
$$;

create or replace function public.current_editorial_role()
returns public.editorial_role
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  portal_role text;
begin
  portal_role := public.current_asnoticias_portal_role_text();
  if portal_role in ('admin', 'partner', 'editor') then
    return portal_role::public.editorial_role;
  end if;
  return null;
end;
$$;

create or replace function public.current_user_is_editor()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select public.current_editorial_role() is not null;
$$;

create or replace function public.current_user_can_publish()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select public.current_editorial_role() = 'admin'::public.editorial_role;
$$;

create or replace function public.current_user_is_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select public.current_editorial_role() = 'admin'::public.editorial_role;
$$;

grant execute on function public.current_asnoticias_portal_role_text() to authenticated, service_role;
grant execute on function public.current_editorial_role() to authenticated, service_role;
grant execute on function public.current_user_is_editor() to authenticated, service_role;
grant execute on function public.current_user_can_publish() to authenticated, service_role;
grant execute on function public.current_user_is_admin() to authenticated, service_role;
