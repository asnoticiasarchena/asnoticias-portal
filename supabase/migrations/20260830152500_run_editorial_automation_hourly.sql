-- Run the AS Noticias editorial automation hourly from Supabase Cron.
-- The workflow still enforces a minimum interval, so accidental double dispatches
-- do not create duplicate publications.
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists supabase_vault with schema vault;

select cron.unschedule(jobid)
from cron.job
where jobname = 'dispatch-asnoticias-portal-editorial';

select cron.schedule(
  'dispatch-asnoticias-portal-editorial',
  '0 * * * *',
  $$
  select net.http_post(
    url := 'https://api.github.com/repos/asnoticiasarchena/asnoticias-portal/actions/workflows/asnoticias-portal-editorial-hourly.yml/dispatches',
    headers := jsonb_build_object(
      'Authorization',
      'Bearer ' || coalesce(
        (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'asnoticias_portal_github_dispatch_token'
          limit 1
        ),
        ''
      ),
      'Accept',
      'application/vnd.github+json',
      'Content-Type',
      'application/json',
      'X-GitHub-Api-Version',
      '2022-11-28',
      'User-Agent',
      'AS-Noticias-Supabase-Cron'
    ),
    body := jsonb_build_object('ref', 'main'),
    timeout_milliseconds := 10000
  );
  $$
);
