create or replace function public.current_user_can_publish()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.editorial_profiles profile
    where profile.id = auth.uid()
      and profile.active = true
      and profile.role = 'admin'::public.editorial_role
  );
$$;

drop policy if exists "Editorial read posts by role" on public.posts;
create policy "Editorial read posts by role"
on public.posts
for select
to authenticated
using (
  public.current_user_can_publish()
  or (
    public.current_editorial_role() in ('partner'::public.editorial_role, 'editor'::public.editorial_role)
    and author_id = auth.uid()
  )
);

drop policy if exists "Editorial insert posts by role" on public.posts;
create policy "Editorial insert posts by role"
on public.posts
for insert
to authenticated
with check (
  public.current_user_can_publish()
  or (
    public.current_editorial_role() in ('partner'::public.editorial_role, 'editor'::public.editorial_role)
    and author_id = auth.uid()
    and status in ('draft'::public.post_status, 'pending_review'::public.post_status)
  )
);

drop policy if exists "Editorial update posts by role" on public.posts;
create policy "Editorial update posts by role"
on public.posts
for update
to authenticated
using (
  public.current_user_can_publish()
  or (
    public.current_editorial_role() in ('partner'::public.editorial_role, 'editor'::public.editorial_role)
    and author_id = auth.uid()
    and status in ('draft'::public.post_status, 'pending_review'::public.post_status, 'rejected'::public.post_status, 'cancelled'::public.post_status)
  )
)
with check (
  public.current_user_can_publish()
  or (
    public.current_editorial_role() in ('partner'::public.editorial_role, 'editor'::public.editorial_role)
    and author_id = auth.uid()
    and status in ('draft'::public.post_status, 'pending_review'::public.post_status, 'cancelled'::public.post_status)
  )
);
