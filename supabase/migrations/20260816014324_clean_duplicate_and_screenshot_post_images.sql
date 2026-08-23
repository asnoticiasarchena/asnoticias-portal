alter table public.posts
  alter column image_url drop not null;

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
    if not (
      tg_op = 'UPDATE'
      and old.status in (
        'published'::public.post_status,
        'scheduled'::public.post_status,
        'pending_review'::public.post_status
      )
      and nullif(btrim(coalesce(new.image_url, '')), '') is null
      and public.post_image_url_is_publishable(old.image_url)
    ) then
      raise exception 'Imagem precisa estar em uma URL pública estável antes de publicar, agendar ou enviar para aprovação.';
    end if;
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

with duplicate_images as (
  select
    post.id,
    row_number() over (
      partition by public.normalized_post_image_url(post.image_url)
      order by post.created_at asc nulls last, post.id asc
    ) as image_rank
  from public.posts post
  where post.deleted_at is null
    and public.normalized_post_image_url(post.image_url) is not null
),
invalid_capture_images as (
  select post.id
  from public.posts post
  where post.deleted_at is null
    and post.image_url ~* '(captura[-_% ]?(de[-_% ]?)?(tela|pantalla)|codex[-_% ]?clipboard|screenshot|screen[-_% ]?shot|print[-_% ]?da[-_% ]?tela)'
),
images_to_clear as (
  select id from duplicate_images where image_rank > 1
  union
  select id from invalid_capture_images
)
update public.posts post
set image_url = null,
    image_alt = null,
    image_caption = null,
    updated_at = now()
from images_to_clear clear
where post.id = clear.id;
