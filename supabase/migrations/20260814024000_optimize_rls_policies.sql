drop policy if exists "Editors manage login codes" on public.editorial_login_codes;
create policy "Editors manage login codes"
on public.editorial_login_codes
for all
to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

drop policy if exists "Readers create own profile" on public.reader_profiles;
create policy "Readers create own profile"
on public.reader_profiles
for insert
to authenticated
with check (id = (select auth.uid()));

drop policy if exists "Readers update own profile" on public.reader_profiles;
create policy "Readers update own profile"
on public.reader_profiles
for update
to authenticated
using (id = (select auth.uid()))
with check (id = (select auth.uid()));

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

drop policy if exists "Readers view own opinion subscription" on public.opinion_subscriptions;
drop policy if exists "Editors read opinion subscriptions" on public.opinion_subscriptions;
drop policy if exists "Authenticated read opinion subscriptions by role" on public.opinion_subscriptions;
create policy "Authenticated read opinion subscriptions by role"
on public.opinion_subscriptions
for select
to authenticated
using (
  user_id = (select auth.uid())
  or coalesce((select public.current_user_is_editor()), false)
);

drop policy if exists "Editorial profiles read access" on public.editorial_profiles;
create policy "Editorial profiles read access"
on public.editorial_profiles
for select
to authenticated
using (
  id = (select auth.uid())
  or coalesce((select public.current_user_can_publish()), false)
);

drop policy if exists "Editorial profiles update own" on public.editorial_profiles;
create policy "Editorial profiles update own"
on public.editorial_profiles
for update
to authenticated
using (
  id = (select auth.uid())
  or coalesce((select public.current_user_is_admin()), false)
)
with check (
  id = (select auth.uid())
  or coalesce((select public.current_user_is_admin()), false)
);

drop policy if exists "Admins insert editorial profiles" on public.editorial_profiles;
create policy "Admins insert editorial profiles"
on public.editorial_profiles
for insert
to authenticated
with check (coalesce((select public.current_user_is_admin()), false));

drop policy if exists "Public reads published posts" on public.posts;
drop policy if exists "Anonymous reads published posts" on public.posts;
create policy "Anonymous reads published posts"
on public.posts
for select
to anon
using (
  status = 'published'
  and deleted_at is null
  and (published_at is null or published_at <= now())
);

drop policy if exists "Editorial read posts by role" on public.posts;
drop policy if exists "Authenticated read posts by role" on public.posts;
create policy "Authenticated read posts by role"
on public.posts
for select
to authenticated
using (
  (
    status = 'published'
    and deleted_at is null
    and (published_at is null or published_at <= now())
  )
  or coalesce((select public.current_user_can_publish()), false)
  or (
    (select public.current_editorial_role()) in ('partner'::public.editorial_role, 'editor'::public.editorial_role)
    and author_id = (select auth.uid())
  )
);

drop policy if exists "Editorial insert posts by role" on public.posts;
create policy "Editorial insert posts by role"
on public.posts
for insert
to authenticated
with check (
  coalesce((select public.current_user_can_publish()), false)
  or (
    (select public.current_editorial_role()) in ('partner'::public.editorial_role, 'editor'::public.editorial_role)
    and author_id = (select auth.uid())
    and status in ('draft'::public.post_status, 'pending_review'::public.post_status)
  )
);

drop policy if exists "Editorial update posts by role" on public.posts;
create policy "Editorial update posts by role"
on public.posts
for update
to authenticated
using (
  coalesce((select public.current_user_can_publish()), false)
  or (
    (select public.current_editorial_role()) in ('partner'::public.editorial_role, 'editor'::public.editorial_role)
    and author_id = (select auth.uid())
    and status in ('draft'::public.post_status, 'pending_review'::public.post_status, 'rejected'::public.post_status, 'cancelled'::public.post_status)
  )
)
with check (
  coalesce((select public.current_user_can_publish()), false)
  or (
    (select public.current_editorial_role()) in ('partner'::public.editorial_role, 'editor'::public.editorial_role)
    and author_id = (select auth.uid())
    and status in ('draft'::public.post_status, 'pending_review'::public.post_status, 'cancelled'::public.post_status)
  )
);

drop policy if exists "Editorial delete posts by role" on public.posts;
create policy "Editorial delete posts by role"
on public.posts
for delete
to authenticated
using (coalesce((select public.current_user_can_publish()), false));
