-- The Portal editorial robot is scheduled by GitHub Actions.
-- Remove the older Supabase Cron dispatch to avoid double runs and duplicate OpenAI spend.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'dispatch-asnoticias-portal-editorial') then
    perform cron.unschedule('dispatch-asnoticias-portal-editorial');
  end if;
end $$;
