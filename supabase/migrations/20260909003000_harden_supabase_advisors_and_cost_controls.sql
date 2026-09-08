-- Final hardening pass for Supabase advisor warnings and low-cost operations.
-- Keeps the public RPC surface explicit while removing default function exposure.

alter table if exists public.asnoticias_schema_migrations enable row level security;

drop policy if exists "Service role manages AS Noticias migration ledger" on public.asnoticias_schema_migrations;
create policy "Service role manages AS Noticias migration ledger"
on public.asnoticias_schema_migrations
for all
to service_role
using (true)
with check (true);

alter table if exists public.reader_signup_attempts enable row level security;

drop policy if exists "Service role manages reader signup attempts" on public.reader_signup_attempts;
create policy "Service role manages reader signup attempts"
on public.reader_signup_attempts
for all
to service_role
using (true)
with check (true);

drop policy if exists "Editors read public news suggestions" on public.public_news_suggestions;
create policy "Editors read public news suggestions"
on public.public_news_suggestions
for select
to authenticated
using (
  exists (
    select 1
    from public.editorial_profiles profile
    where profile.id = (select auth.uid())
      and profile.active = true
      and profile.role = any (array['admin'::public.editorial_role, 'editor'::public.editorial_role])
  )
);

drop policy if exists "Public reads editorial avatars" on storage.objects;
drop policy if exists "Public reads post images" on storage.objects;
drop policy if exists "Public reads reader avatars" on storage.objects;
drop policy if exists "Editorial users upload own avatar" on storage.objects;
drop policy if exists "Editors upload post images" on storage.objects;
drop policy if exists "Readers upload own avatar" on storage.objects;
drop policy if exists "Editorial users update own avatar" on storage.objects;
drop policy if exists "Editors update post images" on storage.objects;
drop policy if exists "Readers update own avatar" on storage.objects;
drop policy if exists "Editorial users delete own avatar" on storage.objects;
drop policy if exists "Editors delete post images" on storage.objects;
drop policy if exists "Readers delete own avatar" on storage.objects;

create policy "Public reads AS Noticias public storage"
on storage.objects
for select
to anon, authenticated
using (bucket_id in ('post-images', 'editorial-avatars', 'reader-avatars'));

create policy "Authenticated uploads AS Noticias storage"
on storage.objects
for insert
to authenticated
with check (
  (
    bucket_id = 'post-images'
    and (
      (select public.current_user_is_admin())
      or exists (
        select 1
        from public.editorial_profiles profile
        where profile.id = (select auth.uid())
          and profile.active = true
          and profile.role = any (array['partner'::public.editorial_role, 'editor'::public.editorial_role])
      )
    )
  )
  or (
    bucket_id = 'editorial-avatars'
    and (select public.current_user_is_editor())
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  or (
    bucket_id = 'reader-avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
);

create policy "Authenticated updates AS Noticias storage"
on storage.objects
for update
to authenticated
using (
  (
    bucket_id = 'post-images'
    and (select public.current_user_is_admin())
  )
  or (
    bucket_id = 'editorial-avatars'
    and (select public.current_user_is_editor())
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  or (
    bucket_id = 'reader-avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
)
with check (
  (
    bucket_id = 'post-images'
    and (select public.current_user_is_admin())
  )
  or (
    bucket_id = 'editorial-avatars'
    and (select public.current_user_is_editor())
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  or (
    bucket_id = 'reader-avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
);

create policy "Authenticated deletes AS Noticias storage"
on storage.objects
for delete
to authenticated
using (
  (
    bucket_id = 'post-images'
    and (select public.current_user_is_admin())
  )
  or (
    bucket_id = 'editorial-avatars'
    and (select public.current_user_is_editor())
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  or (
    bucket_id = 'reader-avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
);

do $$
begin
  if to_regprocedure('public.track_post_breaking_started_at()') is not null then
    alter function public.track_post_breaking_started_at() set search_path = public;
  end if;
end $$;

alter default privileges in schema public revoke execute on functions from public;

revoke execute on function public.asnoticias_portal_job_title(text, text) from public, anon, authenticated;
revoke execute on function public.asnoticias_portal_role_kind(text) from public, anon, authenticated;
revoke execute on function public.asnoticias_portal_uuid_or_null(text) from public, anon, authenticated;
revoke execute on function public.current_asnoticias_portal_role_text() from public, anon, authenticated;
revoke execute on function public.current_editorial_role() from public, anon, authenticated;
revoke execute on function public.current_user_can_publish() from public, anon, authenticated;
revoke execute on function public.current_user_is_admin() from public, anon, authenticated;
revoke execute on function public.current_user_is_editor() from public, anon, authenticated;
revoke execute on function public.enqueue_portal_social_publications() from public, anon, authenticated;
revoke execute on function public.get_comment_like_state(uuid[]) from public, anon, authenticated;
revoke execute on function public.get_editorial_daily_views(integer) from public, anon, authenticated;
revoke execute on function public.get_editorial_overview() from public, anon, authenticated;
revoke execute on function public.get_editorial_post_metrics() from public, anon, authenticated;
revoke execute on function public.get_post_like_state(text) from public, anon, authenticated;
revoke execute on function public.get_public_account_interactions(uuid) from public, anon, authenticated;
revoke execute on function public.get_public_account_profile(text, uuid) from public, anon, authenticated;
revoke execute on function public.get_public_author_posts(uuid) from public, anon, authenticated;
revoke execute on function public.get_public_author_profile(text, uuid) from public, anon, authenticated;
revoke execute on function public.get_public_comment_profiles(uuid[]) from public, anon, authenticated;
revoke execute on function public.get_public_top_posts(integer, integer) from public, anon, authenticated;
revoke execute on function public.get_published_posts_feed() from public, anon, authenticated;
revoke execute on function public.increment_post_view(text) from public, anon, authenticated;
revoke execute on function public.normalize_post_publication_status() from public, anon, authenticated;
revoke execute on function public.normalized_post_image_url(text) from public, anon, authenticated;
revoke execute on function public.post_image_url_is_publishable(text) from public, anon, authenticated;
revoke execute on function public.prevent_duplicate_active_post_image() from public, anon, authenticated;
revoke execute on function public.prevent_editorial_profile_privilege_mutation() from public, anon, authenticated;
revoke execute on function public.publish_due_scheduled_posts() from public, anon, authenticated;
revoke execute on function public.set_updated_at() from public, anon, authenticated;
revoke execute on function public.sync_post_engagement_slug() from public, anon, authenticated;
revoke execute on function public.touch_editorial_suggestions_updated_at() from public, anon, authenticated;
revoke execute on function public.touch_updated_at() from public, anon, authenticated;
revoke execute on function public.track_post_breaking_started_at() from public, anon, authenticated;

grant execute on function public.current_asnoticias_portal_role_text() to authenticated, service_role;
grant execute on function public.current_editorial_role() to authenticated, service_role;
grant execute on function public.current_user_can_publish() to authenticated, service_role;
grant execute on function public.current_user_is_admin() to authenticated, service_role;
grant execute on function public.current_user_is_editor() to authenticated, service_role;

grant execute on function public.get_published_posts_feed() to anon, authenticated, service_role;
grant execute on function public.get_public_top_posts(integer, integer) to anon, authenticated, service_role;
grant execute on function public.increment_post_view(text) to anon, authenticated, service_role;
grant execute on function public.get_public_account_profile(text, uuid) to anon, authenticated, service_role;
grant execute on function public.get_public_author_profile(text, uuid) to anon, authenticated, service_role;
grant execute on function public.get_public_author_posts(uuid) to anon, authenticated, service_role;
grant execute on function public.get_public_account_interactions(uuid) to anon, authenticated, service_role;
grant execute on function public.get_public_comment_profiles(uuid[]) to anon, authenticated, service_role;

grant execute on function public.get_post_like_state(text) to authenticated, service_role;
grant execute on function public.get_comment_like_state(uuid[]) to authenticated, service_role;
grant execute on function public.get_editorial_daily_views(integer) to authenticated, service_role;
grant execute on function public.get_editorial_overview() to authenticated, service_role;
grant execute on function public.get_editorial_post_metrics() to authenticated, service_role;

grant execute on function public.post_image_url_is_publishable(text) to authenticated, service_role;
grant execute on function public.normalized_post_image_url(text) to authenticated, service_role;
grant execute on function public.publish_due_scheduled_posts() to service_role;

drop index if exists public.users_supabase_auth_id_idx;
drop index if exists public.post_view_daily_post_slug_idx;

delete from net._http_response
where created < now() - interval '7 days';

truncate table cron.job_run_details;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'cleanup-asnoticias-operational-logs') then
    perform cron.unschedule('cleanup-asnoticias-operational-logs');
  end if;
end $$;

select cron.schedule(
  'cleanup-asnoticias-operational-logs',
  '17 3 * * *',
  $$
  delete from net._http_response
  where created < now() - interval '7 days';

  delete from cron.job_run_details
  where coalesce(end_time, start_time, now()) < now() - interval '14 days';
  $$
);
