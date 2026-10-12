create table if not exists public.editorial_source_health (
  source_key text primary key,
  territory text not null default '',
  url text not null default '',
  collector text not null,
  status text not null,
  checked_at timestamptz not null default now(),
  candidate_count integer not null default 0,
  detail text not null default ''
);
alter table public.editorial_source_health enable row level security;
revoke all on public.editorial_source_health from anon, authenticated;
grant all on public.editorial_source_health to service_role;
comment on table public.editorial_source_health is 'Last collector attempt per source, including blocked/unparsed/failed checks. Zero candidates is not proof of zero news.';
