create table if not exists public.advertising_sponsors (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid references auth.users(id) on delete set null,
  company_name text not null,
  contact_name text,
  contact_email text,
  logo_url text,
  tagline text not null,
  target_url text,
  status text not null default 'pending_review'
    check (status in ('pending_review', 'active', 'paused', 'rejected', 'archived')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.advertising_campaigns (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid not null references public.advertising_sponsors(id) on delete cascade,
  name text not null,
  status text not null default 'pending_payment'
    check (status in ('draft', 'pending_payment', 'pending_review', 'active', 'paused', 'expired', 'rejected', 'archived')),
  payment_status text not null default 'pending'
    check (payment_status in ('pending', 'paid', 'manual', 'failed', 'refunded', 'canceled')),
  categories text[] not null default '{}'::text[],
  territories text[] not null default '{}'::text[],
  excluded_categories text[] not null default array['sucesos', 'politica', 'opinion', 'opiniao']::text[],
  block_sensitive boolean not null default true,
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  priority integer not null default 0,
  weight integer not null default 1,
  max_posts integer,
  delivered_posts integer not null default 0,
  delivered_impressions integer not null default 0,
  delivered_clicks integer not null default 0,
  last_served_at timestamptz,
  price_cents integer not null default 0,
  currency text not null default 'eur',
  stripe_checkout_session_id text,
  stripe_payment_intent_id text,
  stripe_customer_id text,
  stripe_mode text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (weight > 0),
  check (max_posts is null or max_posts > 0)
);

create table if not exists public.advertising_post_assignments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  campaign_id uuid not null references public.advertising_campaigns(id) on delete cascade,
  placement text not null default 'article_context',
  assigned_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (post_id, placement)
);

create table if not exists public.advertising_events (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid references public.advertising_post_assignments(id) on delete set null,
  campaign_id uuid references public.advertising_campaigns(id) on delete set null,
  post_id uuid references public.posts(id) on delete set null,
  event_type text not null check (event_type in ('impression', 'click', 'social_render', 'reel_render')),
  source text,
  href text,
  user_id uuid references auth.users(id) on delete set null,
  page_path text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.advertising_contract_acceptances (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid references public.advertising_campaigns(id) on delete cascade,
  sponsor_id uuid references public.advertising_sponsors(id) on delete cascade,
  owner_user_id uuid references auth.users(id) on delete set null,
  contract_version text not null,
  contract_hash text not null,
  contract_text text not null,
  legal_name text not null,
  trade_name text,
  tax_id text not null,
  email text not null,
  phone text,
  billing_address text,
  city text,
  province text,
  postal_code text,
  country text,
  buyer_type text,
  price_cents integer not null default 0,
  currency text not null default 'eur',
  accepted_at timestamptz not null default now(),
  accepted_ip text,
  accepted_user_agent text,
  locale text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists advertising_sponsors_owner_idx on public.advertising_sponsors(owner_user_id);
create index if not exists advertising_campaigns_active_match_idx
  on public.advertising_campaigns(status, payment_status, starts_at, ends_at, priority desc, last_served_at);
create index if not exists advertising_campaigns_categories_idx on public.advertising_campaigns using gin(categories);
create index if not exists advertising_campaigns_territories_idx on public.advertising_campaigns using gin(territories);
create index if not exists advertising_campaigns_metadata_idx on public.advertising_campaigns using gin(metadata);
create index if not exists advertising_post_assignments_post_idx on public.advertising_post_assignments(post_id);
create index if not exists advertising_events_campaign_idx on public.advertising_events(campaign_id, created_at desc);
create index if not exists advertising_contract_acceptances_campaign_idx on public.advertising_contract_acceptances(campaign_id, accepted_at desc);
create index if not exists advertising_contract_acceptances_owner_idx on public.advertising_contract_acceptances(owner_user_id, accepted_at desc);

drop trigger if exists advertising_sponsors_touch_updated_at on public.advertising_sponsors;
create trigger advertising_sponsors_touch_updated_at
before update on public.advertising_sponsors
for each row execute function public.touch_updated_at();

drop trigger if exists advertising_campaigns_touch_updated_at on public.advertising_campaigns;
create trigger advertising_campaigns_touch_updated_at
before update on public.advertising_campaigns
for each row execute function public.touch_updated_at();

create or replace function public.asnoticias_post_is_sensitive_for_ads(
  p_category text,
  p_title text,
  p_summary text,
  p_tags text[] default '{}'::text[]
)
returns boolean
language sql
stable
set search_path = public
as $$
  select
    coalesce(lower(p_category), '') in ('sucesos', 'politica', 'opinion', 'opiniao')
    or (
      concat_ws(' ', p_title, p_summary, array_to_string(coalesce(p_tags, '{}'::text[]), ' '))
      ~* '\m(muere|muerte|fallece|fallecido|cad[aá]ver|accidente|atropello|herid[oa]s?|detenid[oa]s?|arrestad[oa]s?|agresi[oó]n|violencia|maltrato|violaci[oó]n|robo|atraco|incendio|desaparecid[oa]|emergencia|112|guardia civil|polic[ií]a|tribunal|juzgado|condena|denuncia|alerta (roja|naranja)|DANA|temporal)\M'
    );
$$;

revoke execute on function public.asnoticias_post_is_sensitive_for_ads(text, text, text, text[]) from public, anon;
grant execute on function public.asnoticias_post_is_sensitive_for_ads(text, text, text, text[]) to authenticated, service_role;

alter table public.advertising_sponsors enable row level security;
alter table public.advertising_campaigns enable row level security;
alter table public.advertising_post_assignments enable row level security;
alter table public.advertising_events enable row level security;
alter table public.advertising_contract_acceptances enable row level security;

drop policy if exists "Sponsors can read own sponsor profiles" on public.advertising_sponsors;
create policy "Sponsors can read own sponsor profiles"
on public.advertising_sponsors
for select
to authenticated
using (owner_user_id = (select auth.uid()) or (select public.current_user_is_admin()));

drop policy if exists "Admins manage sponsor profiles" on public.advertising_sponsors;
create policy "Admins manage sponsor profiles"
on public.advertising_sponsors
for all
to authenticated
using ((select public.current_user_is_admin()))
with check ((select public.current_user_is_admin()));

drop policy if exists "Service role manages sponsor profiles" on public.advertising_sponsors;
create policy "Service role manages sponsor profiles"
on public.advertising_sponsors
for all
to service_role
using (true)
with check (true);

drop policy if exists "Sponsors can read own campaigns" on public.advertising_campaigns;
create policy "Sponsors can read own campaigns"
on public.advertising_campaigns
for select
to authenticated
using (
  (select public.current_user_is_admin())
  or exists (
    select 1
    from public.advertising_sponsors sponsor
    where sponsor.id = advertising_campaigns.sponsor_id
      and sponsor.owner_user_id = (select auth.uid())
  )
);

drop policy if exists "Admins manage campaigns" on public.advertising_campaigns;
create policy "Admins manage campaigns"
on public.advertising_campaigns
for all
to authenticated
using ((select public.current_user_is_admin()))
with check ((select public.current_user_is_admin()));

drop policy if exists "Service role manages campaigns" on public.advertising_campaigns;
create policy "Service role manages campaigns"
on public.advertising_campaigns
for all
to service_role
using (true)
with check (true);

drop policy if exists "Public reads active ad assignments" on public.advertising_post_assignments;
create policy "Public reads active ad assignments"
on public.advertising_post_assignments
for select
to anon, authenticated
using (
  exists (
    select 1
    from public.advertising_campaigns campaign
    join public.advertising_sponsors sponsor on sponsor.id = campaign.sponsor_id
    where campaign.id = advertising_post_assignments.campaign_id
      and campaign.status = 'active'
      and campaign.payment_status in ('paid', 'manual')
      and sponsor.status = 'active'
      and now() between campaign.starts_at and campaign.ends_at
  )
);

drop policy if exists "Admins read ad assignments" on public.advertising_post_assignments;
create policy "Admins read ad assignments"
on public.advertising_post_assignments
for select
to authenticated
using ((select public.current_user_is_admin()));

drop policy if exists "Service role manages ad assignments" on public.advertising_post_assignments;
create policy "Service role manages ad assignments"
on public.advertising_post_assignments
for all
to service_role
using (true)
with check (true);

drop policy if exists "Public inserts ad events" on public.advertising_events;
create policy "Public inserts ad events"
on public.advertising_events
for insert
to anon, authenticated
with check (true);

drop policy if exists "Admins read ad events" on public.advertising_events;
create policy "Admins read ad events"
on public.advertising_events
for select
to authenticated
using ((select public.current_user_is_admin()));

drop policy if exists "Service role manages ad events" on public.advertising_events;
create policy "Service role manages ad events"
on public.advertising_events
for all
to service_role
using (true)
with check (true);

drop policy if exists "Sponsors can read own contract acceptances" on public.advertising_contract_acceptances;
create policy "Sponsors can read own contract acceptances"
on public.advertising_contract_acceptances
for select
to authenticated
using (owner_user_id = (select auth.uid()) or (select public.current_user_is_admin()));

drop policy if exists "Admins read contract acceptances" on public.advertising_contract_acceptances;
create policy "Admins read contract acceptances"
on public.advertising_contract_acceptances
for select
to authenticated
using ((select public.current_user_is_admin()));

drop policy if exists "Service role manages contract acceptances" on public.advertising_contract_acceptances;
create policy "Service role manages contract acceptances"
on public.advertising_contract_acceptances
for all
to service_role
using (true)
with check (true);
