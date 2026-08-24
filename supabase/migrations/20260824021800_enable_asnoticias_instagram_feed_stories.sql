create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists supabase_vault with schema vault;

do $$ begin
  create type public.portal_social_publication_status as enum ('pending', 'publishing', 'published', 'failed', 'skipped');
exception when duplicate_object then null;
end $$;

create table if not exists public.portal_social_publications (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  platform text not null,
  status public.portal_social_publication_status not null default 'pending',
  attempts integer not null default 0,
  max_attempts integer not null default 4,
  provider_id text,
  provider_url text,
  asset_url text,
  last_error text,
  next_attempt_at timestamptz not null default now(),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (post_id, platform)
);

create index if not exists portal_social_publications_due_idx
  on public.portal_social_publications (status, next_attempt_at, created_at)
  where status in ('pending', 'failed');

do $$
begin
  if exists (
    select 1
    from pg_constraint
    where conname = 'portal_social_publications_platform_check'
      and conrelid = 'public.portal_social_publications'::regclass
  ) then
    alter table public.portal_social_publications
      drop constraint portal_social_publications_platform_check;
  end if;
end $$;

delete from public.portal_social_publications
where platform not in ('instagram_feed', 'instagram_story');

alter table public.portal_social_publications
  add constraint portal_social_publications_platform_check
  check (platform in ('instagram_feed', 'instagram_story'));

drop trigger if exists portal_social_publications_touch_updated_at on public.portal_social_publications;
create trigger portal_social_publications_touch_updated_at
before update on public.portal_social_publications
for each row execute function public.touch_updated_at();

alter table public.portal_social_publications enable row level security;

drop policy if exists "Editors read social publications" on public.portal_social_publications;
create policy "Editors read social publications"
on public.portal_social_publications
for select
to authenticated
using (public.current_user_is_editor());

drop policy if exists "Service role manages social publications" on public.portal_social_publications;
create policy "Service role manages social publications"
on public.portal_social_publications
for all
to service_role
using (true)
with check (true);

create or replace function public.enqueue_portal_social_publications()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'published'::public.post_status
     and new.deleted_at is null
     and coalesce(new.published_at, now()) <= now()
     and (
       tg_op = 'INSERT'
       or old.status is distinct from new.status
       or old.published_at is distinct from new.published_at
     ) then
    insert into public.portal_social_publications (post_id, platform)
    values
      (new.id, 'instagram_feed'),
      (new.id, 'instagram_story')
    on conflict (post_id, platform) do nothing;
  end if;

  return new;
end;
$$;

drop trigger if exists posts_enqueue_portal_social_publications on public.posts;
create trigger posts_enqueue_portal_social_publications
after insert or update of status, published_at, deleted_at on public.posts
for each row execute function public.enqueue_portal_social_publications();

do $$
begin
  if exists (select 1 from cron.job where jobname = 'process-asnoticias-portal-social-publications') then
    perform cron.unschedule('process-asnoticias-portal-social-publications');
  end if;
end $$;

select cron.schedule(
  'process-asnoticias-portal-social-publications',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := 'https://asnoticias.es/api/portal-social-publish',
    headers := jsonb_build_object(
      'Authorization',
      'Bearer ' || coalesce(
        (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'asnoticias_portal_supabase_service_role_key'
          limit 1
        ),
        ''
      ),
      'Content-Type',
      'application/json',
      'User-Agent',
      'AS-Noticias-Supabase-Cron'
    ),
    body := jsonb_build_object('source', 'supabase-cron'),
    timeout_milliseconds := 25000
  );
  $$
);

insert into public.portal_social_publications (post_id, platform)
select post.id, platform.name
from public.posts post
cross join (values ('instagram_feed'), ('instagram_story')) as platform(name)
where post.status = 'published'::public.post_status
  and post.deleted_at is null
  and coalesce(post.published_at, now()) <= now()
on conflict (post_id, platform) do update
set status = case
      when public.portal_social_publications.status = 'skipped'::public.portal_social_publication_status
      then 'pending'::public.portal_social_publication_status
      else public.portal_social_publications.status
    end,
    last_error = case
      when public.portal_social_publications.status = 'skipped'::public.portal_social_publication_status
      then null
      else public.portal_social_publications.last_error
    end,
    next_attempt_at = case
      when public.portal_social_publications.status = 'skipped'::public.portal_social_publication_status
      then now()
      else public.portal_social_publications.next_attempt_at
    end,
    updated_at = now();
