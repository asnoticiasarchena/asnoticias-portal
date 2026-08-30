alter table public.public_news_suggestions
  add column if not exists is_anonymous boolean not null default false;
