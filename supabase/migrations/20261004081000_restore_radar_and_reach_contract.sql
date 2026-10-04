-- Restore discovery independently from the two-hour article generator.
select cron.schedule(
  'dispatch-asnoticias-portal-radar', '*/30 * * * *',
  $cron$
  select net.http_post(
    url := 'https://api.github.com/repos/asnoticiasarchena/asnoticias-portal/actions/workflows/asnoticias-portal-radar.yml/dispatches',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name='asnoticias_portal_github_dispatch_token' limit 1),
      'Accept', 'application/vnd.github+json', 'Content-Type', 'application/json',
      'User-Agent', 'AS-Noticias-Supabase-Cron'
    ),
    body := jsonb_build_object('ref','main'), timeout_milliseconds := 10000
  );
  $cron$
);

create or replace function public.asnoticias_post_notifications_enabled(
  meta jsonb, featured boolean default false, breaking boolean default false
)
returns boolean language plpgsql immutable set search_path=public
as $$
declare
  distribution text := lower(trim(coalesce(meta->>'editorialDistribution','')));
  audit_status text := lower(coalesce(meta#>>'{distributionAudit,status}',''));
  decision text := lower(coalesce(meta#>>'{distributionAudit,decision}',''));
begin
  if audit_status in ('pending','running')
    or meta#>>'{publicationClassification,pendingReachAudit}'='true' then return false; end if;
  if distribution in ('silent','silenced','portal_only','portal_only_no_notifications','basic','basic_no_feed','normal','archive') then return false; end if;
  if distribution in ('featured','featured_feed','breaking','full') then return true; end if;
  if audit_status='completed' then return decision in ('featured','breaking'); end if;
  if meta->>'manualPublicationMode'='portal_only_immediate' then return false; end if;
  return coalesce(featured,false) or coalesce(breaking,false);
end;
$$;

-- No historical post updates: never replay notifications as part of a repair.
