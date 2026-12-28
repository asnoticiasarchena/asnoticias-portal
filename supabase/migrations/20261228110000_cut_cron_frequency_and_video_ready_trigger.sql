-- Cut how often the background jobs run. The portal is on Vercel's free plan and was paused
-- for using up its monthly quota; the every-minute social queue call was most of that use.
-- Only the schedules change: each job's command and vault token stay as they are.
--
-- publish-due-scheduled-content (calls asnoticias.es): every minute -> every 5 minutes.
--   Publishing a post already dispatches its social queue at once
--   (zz_posts_dispatch_portal_social_publications_on_publish); this job is the fallback
--   and the clock for posts scheduled for later.
-- publish-ready-article-videos: every minute -> every 15 minutes. A video that becomes
--   ready now releases itself through the trigger below, and publishing the post already
--   releases a ready video (post_release_ready_article_video); the job only covers posts
--   scheduled for later and retries.
-- retry-priority-video-dispatches: every 5 minutes -> hourly.
-- monitor-asnoticias-official-sources: every 15 minutes -> hourly.
-- dispatch-asnoticias-portal-radar: every 30 minutes -> hourly.
do $$
declare
  v_job bigint;
  v_change record;
begin
  for v_change in
    select * from (values
      ('publish-due-scheduled-content', '*/5 * * * *'),
      ('publish-ready-article-videos', '*/15 * * * *'),
      ('retry-priority-video-dispatches', '20 * * * *'),
      ('monitor-asnoticias-official-sources', '40 * * * *'),
      ('dispatch-asnoticias-portal-radar', '50 * * * *')
    ) as t(jobname, schedule)
  loop
    select jobid into v_job from cron.job where jobname = v_change.jobname;
    if v_job is null then
      raise exception 'cron job % not found', v_change.jobname;
    end if;
    perform cron.alter_job(v_job, schedule := v_change.schedule);
  end loop;
end $$;

-- Release a scheduled article video as soon as its file is ready, instead of waiting for the poll.
-- Fires only on the columns that mark the render as done, so the dispatch's own update of
-- generation_options does not fire it again; dispatch_ready_article_video checks everything else
-- (post published and due, not silent, not already released).
create or replace function public.release_article_video_on_ready()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.generated_post_id is not null
    and new.generation_status = 'completed'
    and coalesce(new.generated_reel_url, '') <> ''
    and new.generation_options->>'priorityVideoPublicationStatus' = 'scheduled' then
    begin
      perform public.dispatch_ready_article_video(new.generated_post_id);
    exception when others then
      -- never block saving the finished video; the 15-minute job retries the release
      raise warning 'article video release failed for post %: %', new.generated_post_id, sqlerrm;
    end;
  end if;
  return new;
end;
$$;
revoke all on function public.release_article_video_on_ready() from public, anon, authenticated;

drop trigger if exists suggestion_release_article_video_on_ready on public.editorial_suggestions;
create trigger suggestion_release_article_video_on_ready
after update of generated_reel_url, generation_status on public.editorial_suggestions
for each row
when (new.generated_post_id is not null and new.generation_status = 'completed')
execute function public.release_article_video_on_ready();

select jobname, schedule, active
from cron.job
where jobname in (
  'publish-due-scheduled-content', 'publish-ready-article-videos', 'retry-priority-video-dispatches',
  'monitor-asnoticias-official-sources', 'dispatch-asnoticias-portal-radar'
)
order by jobname;
