alter table public.public_news_suggestions
  add column if not exists editorial_suggestion_id uuid references public.editorial_suggestions(id) on delete set null,
  add column if not exists published_post_id uuid references public.posts(id) on delete set null,
  add column if not exists reviewed_at timestamptz,
  add column if not exists notified_received_at timestamptz,
  add column if not exists notified_published_at timestamptz;

create index if not exists public_news_suggestions_status_created_idx
  on public.public_news_suggestions (status, created_at desc);

create index if not exists public_news_suggestions_editorial_suggestion_idx
  on public.public_news_suggestions (editorial_suggestion_id)
  where editorial_suggestion_id is not null;
