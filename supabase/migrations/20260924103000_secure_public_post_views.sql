create table if not exists public.post_view_events (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  viewed_on date not null,
  session_hash text not null,
  visitor_hash text not null,
  user_agent text,
  referrer text,
  created_at timestamptz not null default now()
);

create unique index if not exists post_view_events_session_day_key
  on public.post_view_events (post_id, session_hash, viewed_on);

create unique index if not exists post_view_events_visitor_day_key
  on public.post_view_events (post_id, visitor_hash, viewed_on);

create index if not exists post_view_events_post_day_idx
  on public.post_view_events (post_id, viewed_on desc);

alter table public.post_view_events enable row level security;

revoke all on public.post_view_events from public;
revoke all on public.post_view_events from anon;
revoke all on public.post_view_events from authenticated;

grant all on public.post_view_events to service_role;
grant select on public.post_view_events to authenticated;

drop policy if exists "Editors can read post view events" on public.post_view_events;
create policy "Editors can read post view events"
  on public.post_view_events
  for select
  to authenticated
  using (
    (select public.current_editorial_role()) = any (
      array[
        'admin'::public.editorial_role,
        'editor'::public.editorial_role,
        'partner'::public.editorial_role
      ]
    )
  );

revoke execute on function public.increment_post_view(text) from public;
revoke execute on function public.increment_post_view(text) from anon;
revoke execute on function public.increment_post_view(text) from authenticated;
grant execute on function public.increment_post_view(text) to service_role;
