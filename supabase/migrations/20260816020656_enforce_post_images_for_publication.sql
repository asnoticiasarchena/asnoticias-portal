create or replace function public.post_image_url_is_publishable(p_image_url text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select coalesce(
    nullif(btrim(p_image_url), '') is not null
    and (
      btrim(p_image_url) ~* '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/post-images/[^[:space:]]+$'
      or btrim(p_image_url) ~* '^https://portal\.oformi\.com\.br/storage/post-images/[^[:space:]]+$'
      or btrim(p_image_url) ~* '^https://portal\.oformi\.com\.br/backgrounds/formi-element-[0-9]{2}\.webp$'
    )
    and btrim(p_image_url) !~* '(captura[-_% ]?(de[-_% ]?)?(tela|pantalla)|codex[-_% ]?clipboard|screenshot|screen[-_% ]?shot|print[-_% ]?da[-_% ]?tela)',
    false
  );
$$;

revoke execute on function public.post_image_url_is_publishable(text) from public, anon;
grant execute on function public.post_image_url_is_publishable(text) to authenticated, service_role;

create or replace function public.normalize_post_publication_status()
returns trigger
language plpgsql
as $$
begin
  if new.status in (
    'published'::public.post_status,
    'scheduled'::public.post_status,
    'pending_review'::public.post_status
  ) and not public.post_image_url_is_publishable(new.image_url) then
    raise exception 'Imagem principal valida e exclusiva e obrigatoria antes de publicar, agendar ou enviar para aprovacao.';
  end if;

  if new.status = 'published'::public.post_status then
    if new.published_at is null then
      new.published_at = now();
    elsif new.published_at > now() then
      new.status = 'scheduled'::public.post_status;
    end if;
  end if;

  return new;
end;
$$;

do $$
begin
  if exists (
    select 1
    from public.posts
    where deleted_at is null
      and status in (
        'published'::public.post_status,
        'scheduled'::public.post_status,
        'pending_review'::public.post_status
      )
      and not public.post_image_url_is_publishable(image_url)
  ) then
    raise exception 'Existem posts publicos, agendados ou em aprovacao sem imagem principal valida.';
  end if;
end;
$$;

alter table public.posts
  alter column image_url set not null;
