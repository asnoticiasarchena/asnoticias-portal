-- Keep the separate AS Noticias radar scheduler disabled for cost control.
-- The editorial automation already runs generate:asnoticias-radar before each
-- generation attempt, so suggestions continue to refresh on the editorial cadence.
create extension if not exists pg_cron with schema pg_catalog;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'dispatch-asnoticias-portal-radar') then
    perform cron.unschedule('dispatch-asnoticias-portal-radar');
  end if;
end $$;
