-- Dispatches the AS Noticias editorial GitHub Action every 30 minutes from Supabase Cron.
-- Requires a Vault secret named asnoticias_portal_github_dispatch_token.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'dispatch-asnoticias-portal-editorial') then
    perform cron.unschedule('dispatch-asnoticias-portal-editorial');
  end if;
end $$;

select cron.schedule(
  'dispatch-asnoticias-portal-editorial',
  '*/30 * * * *',
  $$
  select net.http_post(
    url := 'https://api.github.com/repos/formiagenciacriativa/asnoticias-portal/actions/workflows/asnoticias-portal-editorial-half-hourly.yml/dispatches',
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
      'Formi-Portal-Supabase-Cron'
    ),
    body := jsonb_build_object('ref', 'main'),
    timeout_milliseconds := 10000
  );
  $$
);
