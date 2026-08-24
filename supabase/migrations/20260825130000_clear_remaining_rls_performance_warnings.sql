drop policy if exists "Editors manage login codes" on public.editorial_login_codes;
create policy "Editors manage login codes"
on public.editorial_login_codes
for all
to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

drop policy if exists "Public reads published posts" on public.posts;
create policy "Anonymous reads published posts"
on public.posts
for select
to anon
using (
  status = 'published'::public.post_status
  and deleted_at is null
  and (published_at is null or published_at <= now())
);

drop policy if exists "Editorial read posts by role" on public.posts;
drop policy if exists "Authenticated reads posts by publication or role" on public.posts;
create policy "Authenticated reads posts by publication or role"
on public.posts
for select
to authenticated
using (
  (
    status = 'published'::public.post_status
    and deleted_at is null
    and (published_at is null or published_at <= now())
  )
  or (select public.current_user_can_publish())
  or (
    (select public.current_editorial_role()) = any (array['partner'::public.editorial_role, 'editor'::public.editorial_role])
    and author_id = (select auth.uid())
  )
);
