select cron.unschedule(jobid)
from cron.job
where jobname = 'dispatch-asnoticias-portal-editorial';

select cron.schedule(
  'dispatch-asnoticias-portal-editorial',
  '17 * * * *',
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
