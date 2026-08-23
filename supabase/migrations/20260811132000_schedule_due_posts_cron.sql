create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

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
      headers := '{"Content-Type":"application/json"}'::jsonb,
      body := '{}'::jsonb,
      timeout_milliseconds := 10000
    );
  $$
);
