create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists supabase_vault with schema vault;

create or replace function public.normalized_cover_image_identity_url(p_image_url text)
returns text
language sql
immutable
set search_path = public
as $$
  select nullif(
    lower(
      regexp_replace(
        regexp_replace(
          regexp_replace(
            split_part(split_part(btrim(coalesce(p_image_url, '')), '#', 1), '?', 1),
            '^https?://(www\.)?',
            'https://',
            'i'
          ),
          '/asset/[^/]+/media/',
          '/media/',
          'i'
        ),
        '/+$',
        ''
      )
    ),
    ''
  );
$$;

create or replace function public.normalized_post_cover_source_url(p_editorial_meta jsonb)
returns text
language sql
immutable
set search_path = public
as $$
  select public.normalized_cover_image_identity_url(coalesce(p_editorial_meta->>'coverImageOriginalUrl', ''));
$$;

revoke execute on function public.normalized_cover_image_identity_url(text) from public, anon;
revoke execute on function public.normalized_post_cover_source_url(jsonb) from public, anon;
grant execute on function public.normalized_cover_image_identity_url(text) to authenticated, service_role;
grant execute on function public.normalized_post_cover_source_url(jsonb) to authenticated, service_role;

create or replace function public.prevent_duplicate_active_post_image()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  existing_title text;
  new_image_key text := public.normalized_cover_image_identity_url(new.image_url);
  new_source_key text := public.normalized_post_cover_source_url(new.editorial_meta);
begin
  if new.deleted_at is null
    and new.status in (
      'published'::public.post_status,
      'scheduled'::public.post_status,
      'pending_review'::public.post_status
    )
    and (new_image_key is not null or new_source_key is not null)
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
      and (
        (new_image_key is not null and public.normalized_cover_image_identity_url(post.image_url) = new_image_key)
        or (new_image_key is not null and public.normalized_post_cover_source_url(post.editorial_meta) = new_image_key)
        or (new_source_key is not null and public.normalized_cover_image_identity_url(post.image_url) = new_source_key)
        or (new_source_key is not null and public.normalized_post_cover_source_url(post.editorial_meta) = new_source_key)
      )
    limit 1;

    if existing_title is not null then
      raise exception 'Cada post precisa de uma imagem exclusiva. Esta imagem ou sua origem visual já está em uso em "%".', existing_title;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists posts_prevent_duplicate_active_image on public.posts;
create trigger posts_prevent_duplicate_active_image
before insert or update of status, image_url, editorial_meta, deleted_at on public.posts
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
        and (
          public.normalized_cover_image_identity_url(other.image_url) = public.normalized_cover_image_identity_url(post.image_url)
          or public.normalized_post_cover_source_url(other.editorial_meta) = public.normalized_cover_image_identity_url(post.image_url)
          or public.normalized_cover_image_identity_url(other.image_url) = public.normalized_post_cover_source_url(post.editorial_meta)
          or public.normalized_post_cover_source_url(other.editorial_meta) = public.normalized_post_cover_source_url(post.editorial_meta)
        )
    )
  returning post.id;
end;
$$;

revoke execute on function public.publish_due_scheduled_posts() from public, anon, authenticated;
grant execute on function public.publish_due_scheduled_posts() to service_role;

create or replace function public.dispatch_portal_social_publications_on_publish()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  service_key text;
begin
  if new.status = 'published'::public.post_status
    and new.deleted_at is null
    and coalesce(new.published_at, now()) <= now()
    and (
      tg_op = 'INSERT'
      or old.status is distinct from new.status
    )
  then
    select decrypted_secret
      into service_key
    from vault.decrypted_secrets
    where name = 'asnoticias_portal_supabase_service_role_key'
    limit 1;

    if coalesce(service_key, '') <> '' then
      perform net.http_post(
        url := 'https://asnoticias.es/api/portal-social-publish?post_id=' || new.id::text || '&limit=10',
        headers := jsonb_build_object(
          'Authorization',
          'Bearer ' || service_key,
          'Content-Type',
          'application/json',
          'User-Agent',
          'AS-Noticias-Post-Publish-Trigger'
        ),
        body := jsonb_build_object(
          'source',
          'post-status-published-trigger',
          'post_id',
          new.id::text
        ),
        timeout_milliseconds := 240000
      );
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists zz_posts_dispatch_portal_social_publications_on_publish on public.posts;
create trigger zz_posts_dispatch_portal_social_publications_on_publish
after insert or update of status, published_at, deleted_at on public.posts
for each row execute function public.dispatch_portal_social_publications_on_publish();

revoke execute on function public.dispatch_portal_social_publications_on_publish() from public, anon, authenticated;
grant execute on function public.dispatch_portal_social_publications_on_publish() to service_role;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'process-asnoticias-portal-social-publications') then
    perform cron.unschedule('process-asnoticias-portal-social-publications');
  end if;
end $$;
