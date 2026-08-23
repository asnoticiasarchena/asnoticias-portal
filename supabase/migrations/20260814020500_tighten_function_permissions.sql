alter function public.touch_updated_at() set search_path = public;
alter function public.set_updated_at() set search_path = public;
alter function public.normalize_post_publication_status() set search_path = public;
alter function public.post_image_url_is_publishable(text) set search_path = public;
alter function public.normalized_post_image_url(text) set search_path = public;

revoke execute on function public.touch_updated_at() from public, anon, authenticated;
revoke execute on function public.set_updated_at() from public, anon, authenticated;
revoke execute on function public.normalize_post_publication_status() from public, anon, authenticated;
revoke execute on function public.post_image_url_is_publishable(text) from public, anon, authenticated;
revoke execute on function public.normalized_post_image_url(text) from public, anon, authenticated;
revoke execute on function public.prevent_editorial_profile_privilege_mutation() from public, anon, authenticated;

revoke execute on function public.current_editorial_role() from public, anon;
revoke execute on function public.current_user_can_publish() from public, anon;
revoke execute on function public.current_user_has_opinion_access() from public, anon;
revoke execute on function public.current_user_is_admin() from public, anon;
revoke execute on function public.current_user_is_editor() from public, anon;
grant execute on function public.current_editorial_role() to authenticated;
grant execute on function public.current_user_can_publish() to authenticated;
grant execute on function public.current_user_has_opinion_access() to authenticated;
grant execute on function public.current_user_is_admin() to authenticated;
grant execute on function public.current_user_is_editor() to authenticated;

revoke execute on function public.get_editorial_daily_views(integer) from public, anon;
revoke execute on function public.get_editorial_overview() from public, anon;
revoke execute on function public.get_editorial_post_metrics() from public, anon;
grant execute on function public.get_editorial_daily_views(integer) to authenticated;
grant execute on function public.get_editorial_overview() to authenticated;
grant execute on function public.get_editorial_post_metrics() to authenticated;

revoke execute on function public.get_post_like_state(text) from public, anon;
revoke execute on function public.get_comment_like_state(uuid[]) from public, anon;
revoke execute on function public.get_public_comment_profiles(uuid[]) from public, anon;
grant execute on function public.get_post_like_state(text) to authenticated;
grant execute on function public.get_comment_like_state(uuid[]) to authenticated;
grant execute on function public.get_public_comment_profiles(uuid[]) to authenticated;

revoke execute on function public.publish_due_scheduled_posts() from public, anon, authenticated;
grant execute on function public.publish_due_scheduled_posts() to service_role;

drop policy if exists "Readers read own profile" on public.reader_profiles;
create policy "Readers read own profile"
on public.reader_profiles
for select
to authenticated
using (id = (select auth.uid()));

drop policy if exists "Readers view own post likes" on public.post_likes;
create policy "Readers view own post likes"
on public.post_likes
for select
to authenticated
using (user_id = (select auth.uid()));

drop policy if exists "Readers view own comment likes" on public.post_comment_likes;
create policy "Readers view own comment likes"
on public.post_comment_likes
for select
to authenticated
using (user_id = (select auth.uid()));
