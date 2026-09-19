create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists supabase_vault with schema vault;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'publish-scheduled-posts') then
    perform cron.unschedule('publish-scheduled-posts');
  end if;

  if exists (select 1 from cron.job where jobname = 'process-asnoticias-portal-social-publications') then
    perform cron.unschedule('process-asnoticias-portal-social-publications');
  end if;

  if exists (select 1 from cron.job where jobname = 'publish-due-scheduled-content') then
    perform cron.unschedule('publish-due-scheduled-content');
  end if;

  if exists (select 1 from cron.job where jobname = 'cleanup-published-video-assets') then
    perform cron.unschedule('cleanup-published-video-assets');
  end if;
end $$;

select cron.schedule(
  'publish-due-scheduled-content',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://asnoticias.es/api/portal-social-publish',
    headers := jsonb_build_object(
      'Authorization',
      'Bearer ' || coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'asnoticias_portal_supabase_service_role_key' limit 1), ''),
      'Content-Type',
      'application/json',
      'User-Agent',
      'AS-Noticias-Supabase-Cron'
    ),
    body := jsonb_build_object(
      'source',
      'supabase-cron',
      'job',
      'publish-due-scheduled-content',
      'action',
      'publish-due-scheduled'
    ),
    timeout_milliseconds := 25000
  );
  $$
);

select cron.schedule(
  'cleanup-published-video-assets',
  '23 * * * *',
  $$
  select net.http_post(
    url := 'https://asnoticias.es/api/portal-social-publish',
    headers := jsonb_build_object(
      'Authorization',
      'Bearer ' || coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'asnoticias_portal_supabase_service_role_key' limit 1), ''),
      'Content-Type',
      'application/json',
      'User-Agent',
      'AS-Noticias-Supabase-Cron'
    ),
    body := jsonb_build_object(
      'source',
      'supabase-cron',
      'job',
      'cleanup-published-video-assets',
      'action',
      'cleanup-published-video-assets',
      'limit',
      50
    ),
    timeout_milliseconds := 25000
  );
  $$
);
