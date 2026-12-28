-- Stop calling the portal server (Vercel) when there is nothing to do.
--
-- publish-due-scheduled-content used to POST to asnoticias.es every few minutes whatever the state.
-- The server only did two things there: publish posts whose scheduled time has come (a SQL function,
-- publish_due_scheduled_posts) and publish reels scheduled per network. Now the job publishes the due
-- posts right in the database, with no server call (publishing a post still fires its social dispatch
-- and video release triggers, which call the server only for real work), and calls the server only
-- when a scheduled reel is actually due.
--
-- publish-ready-article-videos is removed: a finished video releases itself
-- (suggestion_release_article_video_on_ready) and publishing a post releases its ready video
-- (post_release_ready_article_video), including posts published by the job above.
--
-- cleanup-published-video-assets (calls asnoticias.es): hourly -> once a day.
do $$
declare
  v_job bigint;
begin
  select jobid into v_job from cron.job where jobname = 'publish-due-scheduled-content';
  if v_job is null then
    raise exception 'cron job publish-due-scheduled-content not found';
  end if;
  perform cron.alter_job(v_job, command := $cmd$
    select public.publish_due_scheduled_posts();
    select net.http_post(
      url := 'https://asnoticias.es/api/portal-social-publish',
      headers := jsonb_build_object(
        'Authorization',
        'Bearer ' || coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'asnoticias_portal_supabase_service_role_key' limit 1), ''),
        'Content-Type', 'application/json',
        'User-Agent', 'AS-Noticias-Supabase-Cron'
      ),
      body := jsonb_build_object('source', 'supabase-cron', 'job', 'publish-due-scheduled-content', 'action', 'publish-due-scheduled'),
      timeout_milliseconds := 25000
    )
    where exists (
      select 1
      from public.editorial_suggestions e
      cross join lateral jsonb_each(
        case when jsonb_typeof(e.generation_options->'reelSocial') = 'object' then e.generation_options->'reelSocial' else '{}'::jsonb end
      ) as network(platform, state)
      where e.generated_reel_url is not null
        and network.state->>'status' = 'scheduled'
        and coalesce(network.state->>'scheduledAt', '') ~ '^\d{4}-\d{2}-\d{2}'
        and (network.state->>'scheduledAt')::timestamptz <= now()
    );
  $cmd$);

  select jobid into v_job from cron.job where jobname = 'cleanup-published-video-assets';
  if v_job is null then
    raise exception 'cron job cleanup-published-video-assets not found';
  end if;
  perform cron.alter_job(v_job, schedule := '23 3 * * *');

  if exists (select 1 from cron.job where jobname = 'publish-ready-article-videos') then
    perform cron.unschedule('publish-ready-article-videos');
  end if;
end $$;

select jobname, schedule, active
from cron.job
order by jobname;

-- Check now that the job's reel test parses and runs (cron only reports errors in its run log).
select count(*) as due_scheduled_reels
from public.editorial_suggestions e
cross join lateral jsonb_each(
  case when jsonb_typeof(e.generation_options->'reelSocial') = 'object' then e.generation_options->'reelSocial' else '{}'::jsonb end
) as network(platform, state)
where e.generated_reel_url is not null
  and network.state->>'status' = 'scheduled'
  and coalesce(network.state->>'scheduledAt', '') ~ '^\d{4}-\d{2}-\d{2}'
  and (network.state->>'scheduledAt')::timestamptz <= now();
