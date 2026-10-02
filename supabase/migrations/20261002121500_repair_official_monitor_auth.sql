-- Provision the matching OFFICIAL_MONITOR_SECRET in Edge secrets and Vault first.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'asnoticias_official_monitor_secret') then
    raise exception 'Missing dedicated official monitor secret in Vault';
  end if;
end $$;

select cron.schedule(
  'monitor-asnoticias-official-sources',
  '*/15 * * * *',
  $job$
    select net.http_post(
      url := 'https://ruhstkkmkzxttxhowhjs.supabase.co/functions/v1/monitor-official-sources',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'asnoticias_portal_supabase_service_role_key' limit 1),
        'x-official-monitor-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'asnoticias_official_monitor_secret' limit 1)
      ),
      body := '{"source":"supabase-cron"}'::jsonb,
      timeout_milliseconds := 120000
    );
  $job$
);
