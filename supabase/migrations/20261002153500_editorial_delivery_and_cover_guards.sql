create or replace function public.guard_synthetic_post_cover()
returns trigger language plpgsql set search_path = public as $$
declare
  source text := lower(coalesce(new.editorial_meta->>'coverImageSource', ''));
  changed boolean := tg_op = 'INSERT';
begin
  if tg_op = 'UPDATE' then
    changed := new.image_url is distinct from old.image_url
      or (new.status is distinct from old.status and new.status::text in ('scheduled', 'published'));
  end if;
  if changed and new.deleted_at is null and new.status::text in ('scheduled', 'published', 'pending_review')
    and (source like 'generated%' or source in ('ai_generated', 'synthetic', 'openai_generated')
      or new.editorial_meta->'coverQa'->>'aiGenerated' = 'true') then
    raise exception 'Synthetic article covers are prohibited. Use a real source/Pexels photograph or an explicitly documented edit of a real photograph.';
  end if;
  return new;
end;
$$;

drop trigger if exists posts_guard_synthetic_cover on public.posts;
create trigger posts_guard_synthetic_cover
before insert or update of image_url, status, editorial_meta on public.posts
for each row execute function public.guard_synthetic_post_cover();

create or replace function public.dispatch_post_notifications_on_publish()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  service_key text;
  enabled boolean := public.asnoticias_post_notifications_enabled(new.editorial_meta, new.is_featured, new.is_breaking);
  dispatch boolean := tg_op = 'INSERT';
begin
  if tg_op = 'UPDATE' then
    dispatch := old.status is distinct from new.status
      or old.published_at is distinct from new.published_at
      or (new.published_at >= now() - interval '24 hours' and enabled
        and not public.asnoticias_post_notifications_enabled(old.editorial_meta, old.is_featured, old.is_breaking));
  end if;
  if new.status::text = 'published' and new.deleted_at is null
    and coalesce(new.published_at, now()) <= now() and enabled and dispatch then
    select decrypted_secret into service_key from vault.decrypted_secrets
      where name = 'asnoticias_portal_supabase_service_role_key' limit 1;
    if coalesce(service_key, '') <> '' then
      perform net.http_post(
        url := 'https://ruhstkkmkzxttxhowhjs.supabase.co/functions/v1/notify-new-post',
        headers := jsonb_build_object('Authorization', 'Bearer ' || service_key,
          'Content-Type', 'application/json', 'User-Agent', 'AS-Noticias-Post-Notification-Trigger'),
        body := jsonb_build_object('source', 'post-status-or-reach-trigger', 'post_id', new.id::text),
        timeout_milliseconds := 180000
      );
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists zz_posts_dispatch_post_notifications_on_publish on public.posts;
create trigger zz_posts_dispatch_post_notifications_on_publish
after insert or update of status, published_at, deleted_at, editorial_meta, is_featured, is_breaking on public.posts
for each row execute function public.dispatch_post_notifications_on_publish();
