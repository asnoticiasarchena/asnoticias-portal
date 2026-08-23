alter table public.newsletter_subscribers
  add column if not exists name text,
  add column if not exists phone_country_code text,
  add column if not exists phone_country_name text,
  add column if not exists phone_area_code text,
  add column if not exists phone_number text,
  add column if not exists subscription_types text[] not null default array['newsletter']::text[],
  add column if not exists newsletter_subscribed_at timestamptz,
  add column if not exists daily_briefing_subscribed_at timestamptz,
  add column if not exists marketing_subscribed_at timestamptz;

update public.newsletter_subscribers
set
  subscription_types = array['newsletter']::text[],
  newsletter_subscribed_at = coalesce(newsletter_subscribed_at, confirmed_at, created_at)
where subscription_types is null or cardinality(subscription_types) = 0;

create index if not exists newsletter_subscribers_subscription_types_idx
  on public.newsletter_subscribers using gin (subscription_types);
