alter table public.editorial_suggestions
  add column if not exists is_favorite boolean not null default false;

create index if not exists editorial_suggestions_favorite_idx
  on public.editorial_suggestions (is_favorite, status, source_published_at desc);
