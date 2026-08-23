alter table public.newsletter_subscribers
  add column if not exists first_name text,
  add column if not exists last_name text,
  add column if not exists alert_categories text[] not null default '{}'::text[];

create index if not exists newsletter_subscribers_alert_categories_idx
  on public.newsletter_subscribers using gin (alert_categories);
