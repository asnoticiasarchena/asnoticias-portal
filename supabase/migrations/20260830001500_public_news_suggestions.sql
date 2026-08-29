create table if not exists public.public_news_suggestions (
  id uuid primary key default gen_random_uuid(),
  name text,
  contact text,
  reference_url text,
  message text not null,
  status text not null default 'new',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists public_news_suggestions_touch_updated_at on public.public_news_suggestions;
create trigger public_news_suggestions_touch_updated_at
before update on public.public_news_suggestions
for each row execute function public.touch_updated_at();

alter table public.public_news_suggestions enable row level security;

drop policy if exists "Anyone can suggest public news" on public.public_news_suggestions;
create policy "Anyone can suggest public news"
on public.public_news_suggestions
for insert
to anon, authenticated
with check (
  length(trim(coalesce(message, ''))) >= 12
  and length(coalesce(name, '')) <= 120
  and length(coalesce(contact, '')) <= 180
  and length(coalesce(reference_url, '')) <= 600
);

drop policy if exists "Editors read public news suggestions" on public.public_news_suggestions;
create policy "Editors read public news suggestions"
on public.public_news_suggestions
for select
to authenticated
using (
  exists (
    select 1
    from public.editorial_profiles profile
    where profile.id = auth.uid()
      and profile.active = true
      and profile.role in ('admin', 'editor')
  )
);
