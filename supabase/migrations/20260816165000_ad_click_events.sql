create table if not exists public.ad_click_events (
  id uuid primary key default gen_random_uuid(),
  placement text not null check (placement = 'formi_app'),
  source text,
  page_path text,
  page_referrer text,
  href text,
  user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists ad_click_events_created_at_idx
  on public.ad_click_events(created_at desc);

create index if not exists ad_click_events_placement_created_at_idx
  on public.ad_click_events(placement, created_at desc);

alter table public.ad_click_events enable row level security;

drop policy if exists "Anyone can register ad clicks" on public.ad_click_events;
create policy "Anyone can register ad clicks"
on public.ad_click_events for insert
to anon, authenticated
with check (
  placement = 'formi_app'
  and (user_id is null or user_id = auth.uid())
);

drop policy if exists "Admins view ad click events" on public.ad_click_events;
create policy "Admins view ad click events"
on public.ad_click_events for select
to authenticated
using (
  exists (
    select 1
    from public.editorial_profiles profile
    where profile.id = auth.uid()
      and profile.active = true
      and profile.role = 'admin'
  )
);
