create table if not exists public.account_notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  news_email boolean not null default true,
  news_push boolean not null default false,
  breaking_push boolean not null default false,
  comments_email boolean not null default true,
  comments_push boolean not null default false,
  newsletter_email boolean not null default true,
  marketing_email boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.account_notification_preferences
  add column if not exists email text,
  add column if not exists news_email boolean not null default true,
  add column if not exists news_push boolean not null default false,
  add column if not exists breaking_push boolean not null default false,
  add column if not exists comments_email boolean not null default true,
  add column if not exists comments_push boolean not null default false,
  add column if not exists newsletter_email boolean not null default true,
  add column if not exists marketing_email boolean not null default false,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

drop trigger if exists account_notification_preferences_touch_updated_at on public.account_notification_preferences;
create trigger account_notification_preferences_touch_updated_at
before update on public.account_notification_preferences
for each row execute function public.set_updated_at();

alter table public.account_notification_preferences enable row level security;

drop policy if exists "Users read own notification preferences" on public.account_notification_preferences;
create policy "Users read own notification preferences"
on public.account_notification_preferences
for select
to authenticated
using (auth.uid() = user_id);

drop policy if exists "Users insert own notification preferences" on public.account_notification_preferences;
create policy "Users insert own notification preferences"
on public.account_notification_preferences
for insert
to authenticated
with check (auth.uid() = user_id);

drop policy if exists "Users update own notification preferences" on public.account_notification_preferences;
create policy "Users update own notification preferences"
on public.account_notification_preferences
for update
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

alter table public.push_subscriptions
  add column if not exists user_id uuid references auth.users(id) on delete set null,
  add column if not exists email text;

create index if not exists push_subscriptions_user_id_idx
  on public.push_subscriptions (user_id)
  where user_id is not null;
