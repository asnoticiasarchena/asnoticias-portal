create table if not exists public.editorial_suggestions (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  summary text not null default '',
  category text not null default 'mercados',
  source_name text not null default '',
  source_url text not null default '',
  source_published_at timestamptz,
  score integer not null default 0,
  status text not null default 'new',
  reason text not null default '',
  tags text[] not null default '{}'::text[],
  discovered_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint editorial_suggestions_status_check check (status in ('new', 'accepted', 'rejected', 'archived'))
);

create unique index if not exists editorial_suggestions_source_url_uidx
  on public.editorial_suggestions (lower(source_url))
  where source_url <> '';

create index if not exists editorial_suggestions_status_discovered_idx
  on public.editorial_suggestions (status, discovered_at desc);

create or replace function public.touch_editorial_suggestions_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists editorial_suggestions_touch_updated_at on public.editorial_suggestions;
create trigger editorial_suggestions_touch_updated_at
before update on public.editorial_suggestions
for each row execute function public.touch_editorial_suggestions_updated_at();
