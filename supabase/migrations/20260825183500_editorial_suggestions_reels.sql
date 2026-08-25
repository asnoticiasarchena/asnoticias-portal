alter table public.editorial_suggestions
  add column if not exists content_kind text not null default 'article',
  add column if not exists attachment_urls text[] not null default '{}'::text[],
  add column if not exists attachment_names text[] not null default '{}'::text[],
  add column if not exists attachment_kinds text[] not null default '{}'::text[],
  add column if not exists generated_reel_url text,
  add column if not exists generated_reel_provider_url text,
  add column if not exists generated_reel_provider_id text;

alter table public.editorial_suggestions
  drop constraint if exists editorial_suggestions_content_kind_check;

alter table public.editorial_suggestions
  add constraint editorial_suggestions_content_kind_check
  check (content_kind in ('article', 'reels', 'article_reels'));

create index if not exists editorial_suggestions_content_kind_idx
  on public.editorial_suggestions (content_kind, status, discovered_at desc);
