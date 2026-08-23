-- Pause automatic social publishing for AS Noticias posts.
-- Editorial content generation remains scheduled separately at 0 and 30 minutes.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'process-asnoticias-portal-social-publications') then
    perform cron.unschedule('process-asnoticias-portal-social-publications');
  end if;
end $$;

drop trigger if exists posts_enqueue_portal_social_publications on public.posts;

update public.portal_social_publications
set status = 'skipped'::public.portal_social_publication_status,
    last_error = 'Postagem automatica social pausada por solicitacao.',
    updated_at = now()
where status in (
  'pending'::public.portal_social_publication_status,
  'failed'::public.portal_social_publication_status,
  'publishing'::public.portal_social_publication_status
);
