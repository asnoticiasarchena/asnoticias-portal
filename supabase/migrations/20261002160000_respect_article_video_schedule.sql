-- Rendering starts early; delivery is released only after the article is published and due.
create or replace function public.dispatch_ready_article_video(post_id uuid)
returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare
  p public.posts%rowtype;
  s public.editorial_suggestions%rowtype;
  token text;
  request_id bigint;
  retries integer;
begin
  select * into p from public.posts where id=post_id for update;
  if not found or p.deleted_at is not null or p.status::text <> 'published'
    or p.published_at is null or p.published_at > now()
    or coalesce(p.editorial_meta->>'editorialDistribution','')='silent'
    or coalesce(p.editorial_meta->'distributionAudit'->>'status','')='pending' then return null; end if;
  select * into s from public.editorial_suggestions
    where generated_post_id=p.id and coalesce(generated_reel_url,'')<>''
      and generation_status='completed'
      and generation_options->>'priorityVideoPublicationStatus'='scheduled'
      and coalesce(generation_options->>'mode','')<>'review'
      and (generation_options->>'priorityVideo'='true' or generation_options->>'articleVideo'='true')
    order by created_at desc limit 1 for update;
  if not found then return null; end if;
  if s.generation_options->>'priorityVideo'='true' and not (coalesce(p.is_breaking,false) or coalesce(p.is_featured,false)) then return null; end if;
  retries := coalesce((s.generation_options->>'priorityVideoReleaseRetries')::integer,0);
  if s.generation_options->>'priorityVideoReleaseDispatchedAt' is not null then
    if retries >= 3 or s.updated_at > now()-interval '5 minutes' or not exists (
      select 1 from net._http_response r
      where r.id=(s.generation_options->>'priorityVideoReleaseRequestId')::bigint
        and (r.status_code >= 400 or r.timed_out)
    ) then return null; end if;
    retries := retries+1;
  end if;
  select decrypted_secret into token from vault.decrypted_secrets
    where name='asnoticias_portal_github_dispatch_token' limit 1;
  if coalesce(token,'')='' then raise exception 'Article video dispatch credential missing'; end if;
  select net.http_post(
    url := 'https://api.github.com/repos/asnoticiasarchena/asnoticias-portal/actions/workflows/asnoticias-portal-reels.yml/dispatches',
    headers := jsonb_build_object('Authorization','Bearer '||token,'Accept','application/vnd.github+json','Content-Type','application/json'),
    body := jsonb_build_object('ref','main','inputs',jsonb_build_object('suggestion_id',s.id,'dry_run','false')),
    timeout_milliseconds := 30000
  ) into request_id;
  update public.editorial_suggestions set generation_options=generation_options||jsonb_build_object(
    'priorityVideoReleaseDispatchedAt',now(),'priorityVideoReleaseRequestId',request_id,
    'priorityVideoReleaseRetries',retries),updated_at=now() where id=s.id;
  return request_id;
end;
$$;
revoke all on function public.dispatch_ready_article_video(uuid) from public,anon,authenticated;
grant execute on function public.dispatch_ready_article_video(uuid) to service_role;

create or replace function public.release_article_video_on_publication()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.dispatch_ready_article_video(new.id);
  return new;
end;
$$;
revoke all on function public.release_article_video_on_publication() from public,anon,authenticated;
drop trigger if exists post_release_ready_article_video on public.posts;
create trigger post_release_ready_article_video after insert or update of status,published_at on public.posts
for each row when (new.status::text='published' and new.deleted_at is null)
execute function public.release_article_video_on_publication();

create or replace function public.dispatch_due_article_videos()
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare candidate record;
begin
  for candidate in
    select distinct p.id from public.posts p join public.editorial_suggestions e on e.generated_post_id=p.id
    where p.status::text='published' and p.deleted_at is null and p.published_at<=now()
      and e.generation_status='completed' and coalesce(e.generated_reel_url,'')<>''
      and e.generation_options->>'priorityVideoPublicationStatus'='scheduled'
    limit 10
  loop
    perform public.dispatch_ready_article_video(candidate.id);
  end loop;
end;
$$;
revoke all on function public.dispatch_due_article_videos() from public,anon,authenticated;
select cron.schedule('publish-ready-article-videos','* * * * *','select public.dispatch_due_article_videos();');
comment on function public.ensure_priority_article_video(uuid) is
  'Start preparing a priority video immediately. The renderer holds delivery until the associated article is published and its publication time has arrived.';
