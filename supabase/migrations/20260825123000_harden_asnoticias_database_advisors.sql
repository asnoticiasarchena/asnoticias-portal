alter table public.editorial_suggestions enable row level security;

drop policy if exists "Editorial team reads suggestions" on public.editorial_suggestions;
create policy "Editorial team reads suggestions"
on public.editorial_suggestions
for select
to authenticated
using (
  public.current_asnoticias_portal_role_text() in ('admin', 'editor', 'partner')
);

drop policy if exists "Editors update suggestions" on public.editorial_suggestions;
create policy "Editors update suggestions"
on public.editorial_suggestions
for update
to authenticated
using (
  public.current_asnoticias_portal_role_text() in ('admin', 'editor')
)
with check (
  public.current_asnoticias_portal_role_text() in ('admin', 'editor')
);

drop policy if exists "Service role manages suggestions" on public.editorial_suggestions;
create policy "Service role manages suggestions"
on public.editorial_suggestions
for all
to service_role
using (true)
with check (true);

alter function public.touch_updated_at() set search_path = public;
alter function public.set_updated_at() set search_path = public;
alter function public.normalize_post_publication_status() set search_path = public;
alter function public.normalized_post_image_url(text) set search_path = public;
alter function public.asnoticias_portal_uuid_or_null(text) set search_path = public;
alter function public.asnoticias_portal_role_kind(text) set search_path = public;
alter function public.asnoticias_portal_job_title(text, text) set search_path = public;
alter function public.touch_editorial_suggestions_updated_at() set search_path = public;

revoke execute on function public.current_asnoticias_portal_role_text() from public, anon;
revoke execute on function public.current_editorial_role() from public, anon;
revoke execute on function public.current_user_can_publish() from public, anon;
revoke execute on function public.current_user_is_admin() from public, anon;
revoke execute on function public.current_user_is_editor() from public, anon;
grant execute on function public.current_asnoticias_portal_role_text() to authenticated, service_role;
grant execute on function public.current_editorial_role() to authenticated, service_role;
grant execute on function public.current_user_can_publish() to authenticated, service_role;
grant execute on function public.current_user_is_admin() to authenticated, service_role;
grant execute on function public.current_user_is_editor() to authenticated, service_role;

revoke execute on function public.enqueue_portal_social_publications() from public, anon, authenticated;
grant execute on function public.enqueue_portal_social_publications() to service_role;

revoke execute on function public.publish_due_scheduled_posts() from public, anon, authenticated;
grant execute on function public.publish_due_scheduled_posts() to service_role;

revoke execute on function public.prevent_editorial_profile_privilege_mutation() from public, anon, authenticated;

revoke execute on function public.get_editorial_daily_views(integer) from public, anon;
revoke execute on function public.get_editorial_overview() from public, anon;
revoke execute on function public.get_editorial_post_metrics() from public, anon;
grant execute on function public.get_editorial_daily_views(integer) to authenticated, service_role;
grant execute on function public.get_editorial_overview() to authenticated, service_role;
grant execute on function public.get_editorial_post_metrics() to authenticated, service_role;

revoke execute on function public.get_post_like_state(text) from public, anon;
revoke execute on function public.get_comment_like_state(uuid[]) from public, anon;
grant execute on function public.get_post_like_state(text) to authenticated, service_role;
grant execute on function public.get_comment_like_state(uuid[]) to authenticated, service_role;
