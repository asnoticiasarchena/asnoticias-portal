create extension if not exists pg_net with schema extensions;
create extension if not exists supabase_vault with schema vault;

create table if not exists public.post_push_notifications (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  push_subscription_id uuid not null references public.push_subscriptions(id) on delete cascade,
  sent_at timestamptz not null default now(),
  unique (post_id, push_subscription_id)
);

create index if not exists post_push_notifications_subscription_id_fk_idx
  on public.post_push_notifications(push_subscription_id);

alter table public.post_push_notifications enable row level security;

drop policy if exists "Editors read push notifications" on public.post_push_notifications;
create policy "Editors read push notifications"
on public.post_push_notifications
for select
to authenticated
using (public.current_user_is_editor());

create or replace function public.dispatch_post_notifications_on_publish()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  service_key text;
  channels jsonb := coalesce(new.editorial_meta->'publicationChannels', '{}'::jsonb);
  has_channels boolean := jsonb_typeof(channels) = 'object' and channels <> '{}'::jsonb;
  email_enabled boolean := (not has_channels) or coalesce((channels->>'email')::boolean, true);
  push_enabled boolean := (not has_channels) or coalesce((channels->>'push')::boolean, true);
begin
  if new.status = 'published'::public.post_status
    and new.deleted_at is null
    and coalesce(new.published_at, now()) <= now()
    and (email_enabled or push_enabled)
    and (
      tg_op = 'INSERT'
      or old.status is distinct from new.status
      or old.published_at is distinct from new.published_at
    )
  then
    select decrypted_secret
      into service_key
    from vault.decrypted_secrets
    where name = 'asnoticias_portal_supabase_service_role_key'
    limit 1;

    if coalesce(service_key, '') <> '' then
      perform net.http_post(
        url := 'https://ruhstkkmkzxttxhowhjs.supabase.co/functions/v1/notify-new-post',
        headers := jsonb_build_object(
          'Authorization',
          'Bearer ' || service_key,
          'Content-Type',
          'application/json',
          'User-Agent',
          'AS-Noticias-Post-Notification-Trigger'
        ),
        body := jsonb_build_object(
          'source',
          'post-status-published-trigger',
          'post_id',
          new.id::text
        ),
        timeout_milliseconds := 180000
      );
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists zz_posts_dispatch_post_notifications_on_publish on public.posts;
create trigger zz_posts_dispatch_post_notifications_on_publish
after insert or update of status, published_at, deleted_at on public.posts
for each row execute function public.dispatch_post_notifications_on_publish();

revoke execute on function public.dispatch_post_notifications_on_publish() from public, anon, authenticated;
grant execute on function public.dispatch_post_notifications_on_publish() to service_role;
