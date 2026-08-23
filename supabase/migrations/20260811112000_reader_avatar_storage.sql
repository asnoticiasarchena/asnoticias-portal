insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'reader-avatars',
  'reader-avatars',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public reads reader avatars" on storage.objects;
create policy "Public reads reader avatars"
on storage.objects
for select
to anon, authenticated
using (bucket_id = 'reader-avatars');

drop policy if exists "Readers upload own avatar" on storage.objects;
create policy "Readers upload own avatar"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'reader-avatars'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Readers update own avatar" on storage.objects;
create policy "Readers update own avatar"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'reader-avatars'
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'reader-avatars'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Readers delete own avatar" on storage.objects;
create policy "Readers delete own avatar"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'reader-avatars'
  and (storage.foldername(name))[1] = auth.uid()::text
);
