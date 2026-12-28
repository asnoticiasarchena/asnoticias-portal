-- process-asnoticias-portal-social-publications calls the portal server (Vercel) every 5 minutes to
-- work the social queue, even when the queue is empty. It was created outside these migrations.
-- Keep the schedule, but call the server only when a queue item is due (the same rule the server
-- uses to pick items: pending or failed, due, fewer than 4 attempts, post published and not deleted).
do $$
declare
  v_job bigint;
begin
  select jobid into v_job from cron.job where jobname = 'process-asnoticias-portal-social-publications';
  if v_job is null then
    raise exception 'cron job process-asnoticias-portal-social-publications not found';
  end if;
  perform cron.alter_job(v_job, command := $cmd$
    select net.http_post(
      url := 'https://asnoticias.es/api/portal-social-publish',
      headers := jsonb_build_object(
        'Authorization',
        'Bearer ' || coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'asnoticias_portal_supabase_service_role_key' limit 1), ''),
        'Content-Type', 'application/json',
        'User-Agent', 'AS-Noticias-Supabase-Cron'
      ),
      body := jsonb_build_object('source', 'supabase-cron', 'job', 'process-asnoticias-portal-social-publications', 'limit', 5),
      timeout_milliseconds := 25000
    )
    where exists (
      select 1
      from public.portal_social_publications q
      join public.posts p on p.id = q.post_id
      where q.status in ('pending', 'failed')
        and q.next_attempt_at <= now()
        and q.attempts < 4
        and p.status::text = 'published'
        and p.deleted_at is null
    );
  $cmd$);
end $$;

select count(*) as due_social_items
from public.portal_social_publications q
join public.posts p on p.id = q.post_id
where q.status in ('pending', 'failed')
  and q.next_attempt_at <= now()
  and q.attempts < 4
  and p.status::text = 'published'
  and p.deleted_at is null;
