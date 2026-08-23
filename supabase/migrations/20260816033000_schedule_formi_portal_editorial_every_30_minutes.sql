create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists supabase_vault with schema vault;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'dispatch-asnoticias-portal-editorial') then
    perform cron.unschedule('dispatch-asnoticias-portal-editorial');
  end if;
end;
$$;

select cron.schedule(
  'dispatch-asnoticias-portal-editorial',
  '*/30 * * * *',
  $$
    select net.http_post(
      url := 'https://edakwmhqsmsantjulhkd.supabase.co/functions/v1/dispatch-asnoticias-portal-editorial',
      headers := jsonb_build_object(
        'Content-Type',
        'application/json',
        'x-cron-secret',
        coalesce(
          (
            select decrypted_secret
            from vault.decrypted_secrets
            where name = 'scheduled_posts_cron_secret'
            limit 1
          ),
          ''
        )
      ),
      body := jsonb_build_object('source', 'supabase-cron', 'site', 'portal-formi'),
      timeout_milliseconds := 10000
    );
  $$
);
