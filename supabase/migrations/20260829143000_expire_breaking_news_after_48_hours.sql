alter table public.posts
  add column if not exists breaking_started_at timestamptz;

update public.posts
set breaking_started_at = coalesce(breaking_started_at, published_at, updated_at, created_at, now())
where is_breaking = true
  and breaking_started_at is null;

create or replace function public.track_post_breaking_started_at()
returns trigger
language plpgsql
as $$
begin
  if TG_OP = 'INSERT' and new.is_breaking = true then
    new.breaking_started_at = coalesce(new.breaking_started_at, now());
  elsif TG_OP = 'UPDATE' and new.is_breaking = true and coalesce(old.is_breaking, false) = false then
    new.breaking_started_at = now();
  elsif new.is_breaking = false then
    new.breaking_started_at = null;
  end if;

  return new;
end;
$$;

drop trigger if exists posts_track_breaking_started_at on public.posts;
create trigger posts_track_breaking_started_at
before update of is_breaking on public.posts
for each row
execute function public.track_post_breaking_started_at();

drop trigger if exists posts_track_breaking_started_at_insert on public.posts;
create trigger posts_track_breaking_started_at_insert
before insert on public.posts
for each row
when (new.is_breaking = true)
execute function public.track_post_breaking_started_at();

select cron.unschedule('expire-breaking-news-after-48-hours')
where exists (
  select 1
  from cron.job
  where jobname = 'expire-breaking-news-after-48-hours'
);

select cron.schedule(
  'expire-breaking-news-after-48-hours',
  '5 * * * *',
  $$
  update public.posts
  set is_breaking = false,
      breaking_started_at = null,
      updated_at = now()
  where is_breaking = true
    and coalesce(breaking_started_at, published_at, created_at) <= now() - interval '48 hours';
  $$
);
