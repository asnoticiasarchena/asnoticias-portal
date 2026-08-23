create or replace function public.post_image_url_is_publishable(p_image_url text)
returns boolean
language sql
immutable
as $$
  select coalesce(
    btrim(p_image_url) ~* '^https://[^[:space:]]+$'
    and (
      btrim(p_image_url) ~* '^https://[^/]+/storage/v1/object/public/'
      or btrim(p_image_url) ~* '^https://[^?]+\.(png|jpe?g|webp|avif)(\?.*)?$'
      or btrim(p_image_url) ~* '^https://readdy\.ai/api/search-image\?'
    ),
    false
  );
$$;

grant execute on function public.post_image_url_is_publishable(text) to anon, authenticated;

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
    raise exception 'Imagem precisa estar em uma URL pública estável antes de publicar, agendar ou enviar para aprovação.';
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

drop trigger if exists posts_normalize_publication_status on public.posts;
create trigger posts_normalize_publication_status
before insert or update of status, published_at, image_url on public.posts
for each row execute function public.normalize_post_publication_status();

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
  returning post.id;
end;
$$;

grant execute on function public.publish_due_scheduled_posts() to authenticated;
