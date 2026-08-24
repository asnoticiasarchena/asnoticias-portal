update public.ad_click_events
set placement = 'asnoticias_whatsapp'
where placement = 'formi_app';

alter table public.ad_click_events
drop constraint if exists ad_click_events_placement_check;

alter table public.ad_click_events
add constraint ad_click_events_placement_check
check (placement in ('asnoticias_whatsapp'));

drop policy if exists "Anyone can register ad clicks" on public.ad_click_events;
create policy "Anyone can register ad clicks"
on public.ad_click_events
for insert
to anon, authenticated
with check (
  placement = 'asnoticias_whatsapp'
  and (user_id is null or user_id = (select auth.uid()))
);

drop policy if exists "Admins view ad click events" on public.ad_click_events;
create policy "Admins view ad click events"
on public.ad_click_events
for select
to authenticated
using (
  exists (
    select 1
    from public.editorial_profiles profile
    where profile.id = (select auth.uid())
      and profile.active = true
      and profile.role = 'admin'::public.editorial_role
  )
);

drop policy if exists "Users read own notification preferences" on public.account_notification_preferences;
create policy "Users read own notification preferences"
on public.account_notification_preferences
for select
to authenticated
using (user_id = (select auth.uid()));

drop policy if exists "Users insert own notification preferences" on public.account_notification_preferences;
create policy "Users insert own notification preferences"
on public.account_notification_preferences
for insert
to authenticated
with check (user_id = (select auth.uid()));

drop policy if exists "Users update own notification preferences" on public.account_notification_preferences;
create policy "Users update own notification preferences"
on public.account_notification_preferences
for update
to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

drop policy if exists "Editorial profiles read access" on public.editorial_profiles;
create policy "Editorial profiles read access"
on public.editorial_profiles
for select
to authenticated
using (
  id = (select auth.uid())
  or (select public.current_user_can_publish())
);

drop policy if exists "Editorial profiles update own" on public.editorial_profiles;
create policy "Editorial profiles update own"
on public.editorial_profiles
for update
to authenticated
using (
  id = (select auth.uid())
  or (select public.current_user_is_admin())
)
with check (
  id = (select auth.uid())
  or (select public.current_user_is_admin())
);

drop policy if exists "Admins insert editorial profiles" on public.editorial_profiles;
create policy "Admins insert editorial profiles"
on public.editorial_profiles
for insert
to authenticated
with check ((select public.current_user_is_admin()));

drop policy if exists "Readers like comments" on public.post_comment_likes;
create policy "Readers like comments"
on public.post_comment_likes
for insert
to authenticated
with check (user_id = (select auth.uid()));

drop policy if exists "Readers remove own comment likes" on public.post_comment_likes;
create policy "Readers remove own comment likes"
on public.post_comment_likes
for delete
to authenticated
using (user_id = (select auth.uid()));

drop policy if exists "Readers view own comment likes" on public.post_comment_likes;
create policy "Readers view own comment likes"
on public.post_comment_likes
for select
to authenticated
using (user_id = (select auth.uid()));

drop policy if exists "Readers create own comments" on public.post_comments;
create policy "Readers create own comments"
on public.post_comments
for insert
to authenticated
with check (user_id = (select auth.uid()) and status = 'active');

drop policy if exists "Readers update own comments" on public.post_comments;
create policy "Readers update own comments"
on public.post_comments
for update
to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

drop policy if exists "Readers like posts" on public.post_likes;
create policy "Readers like posts"
on public.post_likes
for insert
to authenticated
with check (user_id = (select auth.uid()));

drop policy if exists "Readers remove own post likes" on public.post_likes;
create policy "Readers remove own post likes"
on public.post_likes
for delete
to authenticated
using (user_id = (select auth.uid()));

drop policy if exists "Readers view own post likes" on public.post_likes;
create policy "Readers view own post likes"
on public.post_likes
for select
to authenticated
using (user_id = (select auth.uid()));

drop policy if exists "Editorial read posts by role" on public.posts;
create policy "Editorial read posts by role"
on public.posts
for select
to authenticated
using (
  (select public.current_user_can_publish())
  or (
    (select public.current_editorial_role()) = any (array['partner'::public.editorial_role, 'editor'::public.editorial_role])
    and author_id = (select auth.uid())
  )
);

drop policy if exists "Editorial insert posts by role" on public.posts;
create policy "Editorial insert posts by role"
on public.posts
for insert
to authenticated
with check (
  (select public.current_user_can_publish())
  or (
    (select public.current_editorial_role()) = any (array['partner'::public.editorial_role, 'editor'::public.editorial_role])
    and author_id = (select auth.uid())
    and status = any (array['draft'::public.post_status, 'pending_review'::public.post_status])
  )
);

drop policy if exists "Editorial update posts by role" on public.posts;
create policy "Editorial update posts by role"
on public.posts
for update
to authenticated
using (
  (select public.current_user_can_publish())
  or (
    (select public.current_editorial_role()) = any (array['partner'::public.editorial_role, 'editor'::public.editorial_role])
    and author_id = (select auth.uid())
    and status = any (array['draft'::public.post_status, 'pending_review'::public.post_status, 'rejected'::public.post_status, 'cancelled'::public.post_status])
  )
)
with check (
  (select public.current_user_can_publish())
  or (
    (select public.current_editorial_role()) = any (array['partner'::public.editorial_role, 'editor'::public.editorial_role])
    and author_id = (select auth.uid())
    and status = any (array['draft'::public.post_status, 'pending_review'::public.post_status, 'cancelled'::public.post_status])
  )
);

drop policy if exists "Editorial delete posts by role" on public.posts;
create policy "Editorial delete posts by role"
on public.posts
for delete
to authenticated
using ((select public.current_user_can_publish()));

drop policy if exists "Readers create own profile" on public.reader_profiles;
create policy "Readers create own profile"
on public.reader_profiles
for insert
to authenticated
with check (id = (select auth.uid()));

drop policy if exists "Readers read own profile" on public.reader_profiles;
create policy "Readers read own profile"
on public.reader_profiles
for select
to authenticated
using (id = (select auth.uid()));

drop policy if exists "Readers update own profile" on public.reader_profiles;
create policy "Readers update own profile"
on public.reader_profiles
for update
to authenticated
using (id = (select auth.uid()))
with check (id = (select auth.uid()));

drop policy if exists "Users can read own profile" on public.users;
create policy "Users can read own profile"
on public.users
for select
to authenticated
using (
  supabase_auth_id = ((select auth.uid())::text)
  or role = any (array['admin'::text, 'creative_partner'::text])
);
