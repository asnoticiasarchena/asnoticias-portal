-- Editorial generation every hour instead of every two hours.
-- 05-22 UTC covers 07-23 in Madrid in both winter (UTC+1) and summer (UTC+2);
-- the generator itself enforces Madrid active hours, the daily cap and urgent exceptions
-- (scripts/lib/publication-volume.mjs). Only the schedule changes: the dispatch command
-- and its vault token stay as they are.
do $$
declare
  v_job bigint;
begin
  select jobid into v_job from cron.job where jobname = 'dispatch-asnoticias-portal-editorial';
  if v_job is null then
    raise exception 'cron job dispatch-asnoticias-portal-editorial not found';
  end if;
  perform cron.alter_job(v_job, schedule := '0 5-22 * * *');
end $$;

select jobname, schedule, active
from cron.job
where jobname = 'dispatch-asnoticias-portal-editorial';
