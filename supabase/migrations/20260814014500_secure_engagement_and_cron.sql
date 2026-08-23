create extension if not exists supabase_vault with schema vault;

drop policy if exists "Readers view post likes" on public.post_likes;
drop policy if exists "Readers view own post likes" on public.post_likes;
create policy "Readers view own post likes"
on public.post_likes
for select
to authenticated
using (user_id = auth.uid());

drop policy if exists "Readers view comment likes" on public.post_comment_likes;
drop policy if exists "Readers view own comment likes" on public.post_comment_likes;
create policy "Readers view own comment likes"
on public.post_comment_likes
for select
to authenticated
using (user_id = auth.uid());

create or replace function public.get_post_like_state(p_post_slug text)
returns table (
  likes_count bigint,
  liked_by_me boolean
)
language sql
security definer
set search_path = public
stable
as $$
  select
    count(*)::bigint as likes_count,
    coalesce(bool_or(post_like.user_id = auth.uid()), false) as liked_by_me
  from public.post_likes post_like
  where post_like.post_slug = p_post_slug;
$$;

grant execute on function public.get_post_like_state(text) to authenticated;

create or replace function public.get_comment_like_state(p_comment_ids uuid[])
returns table (
  comment_id uuid,
  likes_count bigint,
  liked_by_me boolean
)
language sql
security definer
set search_path = public
stable
as $$
  with requested as (
    select distinct unnest(coalesce(p_comment_ids, '{}'::uuid[])) as comment_id
    limit 200
  )
  select
    requested.comment_id,
    count(comment_like.id)::bigint as likes_count,
    coalesce(bool_or(comment_like.user_id = auth.uid()), false) as liked_by_me
  from requested
  left join public.post_comment_likes comment_like
    on comment_like.comment_id = requested.comment_id
  group by requested.comment_id;
$$;

grant execute on function public.get_comment_like_state(uuid[]) to authenticated;

revoke execute on function public.publish_due_scheduled_posts() from anon;
revoke execute on function public.publish_due_scheduled_posts() from authenticated;
grant execute on function public.publish_due_scheduled_posts() to service_role;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'publish-scheduled-posts') then
    perform cron.unschedule('publish-scheduled-posts');
  end if;
end;
$$;

select cron.schedule(
  'publish-scheduled-posts',
  '*/5 * * * *',
  $$
    select net.http_post(
      url := 'https://ftligozhjmexvifnrlan.supabase.co/functions/v1/publish-scheduled-posts',
      headers := jsonb_build_object(
        'Content-Type',
        'application/json',
        'x-cron-secret',
        coalesce(
          (
            select decrypted_secret
            from vault.decrypted_secrets
            where name = 'scheduled_posts_cron_secret'
            limit 1
          ),
          ''
        )
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 10000
    );
  $$
);
