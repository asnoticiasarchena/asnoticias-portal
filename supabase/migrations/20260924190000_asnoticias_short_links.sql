create table if not exists public.portal_short_links (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'l' check (kind in ('l', 'r')),
  code text not null check (code ~ '^[a-z0-9][a-z0-9_-]{1,79}$'),
  label text,
  campaign text,
  destination_path text not null check (destination_path ~ '^/' and destination_path !~ '^//'),
  active boolean not null default true,
  click_count bigint not null default 0,
  last_clicked_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (kind, code)
);

create index if not exists portal_short_links_active_idx
  on public.portal_short_links (active, kind, code);

create index if not exists portal_short_links_destination_idx
  on public.portal_short_links (destination_path, campaign)
  where active = true;

drop trigger if exists portal_short_links_touch_updated_at on public.portal_short_links;
create trigger portal_short_links_touch_updated_at
before update on public.portal_short_links
for each row execute function public.touch_updated_at();

alter table public.portal_short_links enable row level security;

drop policy if exists portal_short_links_editor_select on public.portal_short_links;
create policy portal_short_links_editor_select
on public.portal_short_links
for select
using ((select public.current_user_is_editor()));

drop policy if exists portal_short_links_service_all on public.portal_short_links;
create policy portal_short_links_service_all
on public.portal_short_links
for all
to service_role
using (true)
with check (true);
