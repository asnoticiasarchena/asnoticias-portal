alter table public.public_news_suggestions
  add column if not exists attachment_urls text[] not null default '{}'::text[],
  add column if not exists attachment_names text[] not null default '{}'::text[],
  add column if not exists attachment_kinds text[] not null default '{}'::text[];

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('public-suggestion-attachments', 'public-suggestion-attachments', true, null, null)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
