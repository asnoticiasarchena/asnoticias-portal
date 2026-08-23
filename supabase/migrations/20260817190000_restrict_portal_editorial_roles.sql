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
    else null
  end;

  return portal_role;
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
    when 'owner' then 'editorial'
    when 'super_admin' then 'editorial'
    when 'creative_partner' then 'editorial'
    when 'parceiro_criativo' then 'editorial'
    when 'parceiro' then 'editorial'
    when 'partner' then 'editorial'
    when 'partner_editorial' then 'editorial'
    when 'parceiro_editorial' then 'editorial'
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
      when 'owner' then 'Administrador AS Noticias'
      when 'super_admin' then 'Administrador AS Noticias'
      when 'creative_partner' then 'Colaborador AS Noticias'
      when 'parceiro_criativo' then 'Colaborador AS Noticias'
      when 'parceiro' then 'Colaborador AS Noticias'
      when 'partner' then 'Colaborador AS Noticias'
      when 'partner_editorial' then 'Colaborador AS Noticias'
      when 'parceiro_editorial' then 'Colaborador AS Noticias'
      else null::text
    end
  );
$$;

grant execute on function public.current_asnoticias_portal_role_text() to authenticated, service_role;
grant execute on function public.asnoticias_portal_role_kind(text) to authenticated, service_role;
grant execute on function public.asnoticias_portal_job_title(text, text) to authenticated, service_role;
