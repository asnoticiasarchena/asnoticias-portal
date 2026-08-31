alter table public.editorial_profiles
  add column if not exists allowed_categories text[] not null default '{}'::text[],
  add column if not exists requires_approval boolean not null default true,
  add column if not exists can_publish_direct boolean not null default false;

update public.editorial_profiles
set requires_approval = false,
    can_publish_direct = true
where role = 'admin'::public.editorial_role;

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
      and (
        profile.role = 'admin'::public.editorial_role
        or (profile.can_publish_direct = true and profile.requires_approval = false)
      )
  );
$$;

drop policy if exists "Editorial insert posts by role" on public.posts;
create policy "Editorial insert posts by role"
on public.posts
for insert
to authenticated
with check (
  (select public.current_user_is_admin())
  or exists (
    select 1
    from public.editorial_profiles profile
    where profile.id = (select auth.uid())
      and profile.active = true
      and profile.role = any (array['partner'::public.editorial_role, 'editor'::public.editorial_role])
      and posts.author_id = (select auth.uid())
      and (
        coalesce(array_length(profile.allowed_categories, 1), 0) = 0
        or posts.category::text = any (profile.allowed_categories)
      )
      and posts.is_breaking = false
      and posts.is_featured = false
      and (
        (profile.can_publish_direct = true and profile.requires_approval = false and posts.status = any (array['draft'::public.post_status, 'published'::public.post_status, 'scheduled'::public.post_status]))
        or posts.status = any (array['draft'::public.post_status, 'pending_review'::public.post_status])
      )
  )
);

drop policy if exists "Editorial update posts by role" on public.posts;
create policy "Editorial update posts by role"
on public.posts
for update
to authenticated
using (
  (select public.current_user_is_admin())
  or exists (
    select 1
    from public.editorial_profiles profile
    where profile.id = (select auth.uid())
      and profile.active = true
      and profile.role = any (array['partner'::public.editorial_role, 'editor'::public.editorial_role])
      and posts.author_id = (select auth.uid())
  )
)
with check (
  (select public.current_user_is_admin())
  or exists (
    select 1
    from public.editorial_profiles profile
    where profile.id = (select auth.uid())
      and profile.active = true
      and profile.role = any (array['partner'::public.editorial_role, 'editor'::public.editorial_role])
      and posts.author_id = (select auth.uid())
      and (
        coalesce(array_length(profile.allowed_categories, 1), 0) = 0
        or posts.category::text = any (profile.allowed_categories)
      )
      and posts.is_breaking = false
      and posts.is_featured = false
      and (
        (profile.can_publish_direct = true and profile.requires_approval = false and posts.status = any (array['draft'::public.post_status, 'published'::public.post_status, 'scheduled'::public.post_status]))
        or posts.status = any (array['draft'::public.post_status, 'pending_review'::public.post_status])
      )
  )
);

drop policy if exists "Editorial delete posts by role" on public.posts;
create policy "Editorial delete posts by role"
on public.posts
for delete
to authenticated
using ((select public.current_user_is_admin()));

drop policy if exists "Editors upload post images" on storage.objects;
create policy "Editors upload post images"
on storage.objects
for insert
to authenticated
with check (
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
);

drop policy if exists "Editors update post images" on storage.objects;
create policy "Editors update post images"
on storage.objects
for update
to authenticated
using (bucket_id = 'post-images' and (select public.current_user_is_admin()))
with check (bucket_id = 'post-images' and (select public.current_user_is_admin()));

drop policy if exists "Editors delete post images" on storage.objects;
create policy "Editors delete post images"
on storage.objects
for delete
to authenticated
using (bucket_id = 'post-images' and (select public.current_user_is_admin()));
