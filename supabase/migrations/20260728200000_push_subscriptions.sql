create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  source text,
  status text not null default 'active' check (status in ('active', 'revoked', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_notified_at timestamptz
);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists push_subscriptions_touch_updated_at on public.push_subscriptions;
create trigger push_subscriptions_touch_updated_at
before update on public.push_subscriptions
for each row execute function public.set_updated_at();

alter table public.push_subscriptions enable row level security;

drop policy if exists "Editors read push subscriptions" on public.push_subscriptions;
create policy "Editors read push subscriptions"
on public.push_subscriptions
for select
to authenticated
using (public.current_user_is_editor());

drop policy if exists "Editors manage push subscriptions" on public.push_subscriptions;
create policy "Editors manage push subscriptions"
on public.push_subscriptions
for update
to authenticated
using (public.current_user_is_editor())
with check (public.current_user_is_editor());
