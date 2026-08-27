create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists supabase_vault with schema vault;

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
      headers := jsonb_build_object(
        'Authorization',
        'Bearer ' || coalesce(
          (
            select decrypted_secret
            from vault.decrypted_secrets
            where name = 'asnoticias_portal_supabase_service_role_key'
            limit 1
          ),
          ''
        ),
        'Content-Type',
        'application/json',
        'User-Agent',
        'AS-Noticias-Supabase-Cron'
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 10000
    );
  $$
);
