-- A priority article has an independent video lifecycle, including scheduled posts.
alter table public.posts alter column is_featured set default false;
create or replace function public.ensure_priority_article_video(post_id uuid)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  p public.posts%rowtype;
  s public.editorial_suggestions%rowtype;
  sid uuid;
  token text;
  request_id bigint;
  options jsonb;
  media text[];
  level text;
begin
  select * into p from public.posts where id = post_id for update;
  if not found or p.deleted_at is not null or p.status::text not in ('published', 'scheduled')
     or not (coalesce(p.is_breaking,false) or coalesce(p.is_featured,false))
     or coalesce(p.editorial_meta->>'editorialDistribution','') = 'silent'
     or coalesce(p.editorial_meta->'distributionAudit'->>'status','') = 'pending'
     or coalesce(p.image_url,'') = '' then return null; end if;

  -- Reuse manual/article/audit requests too; never create a second video for a post.
  select * into s from public.editorial_suggestions
  where generated_post_id = p.id and content_kind in ('reels','article_reels')
  order by (coalesce(generated_reel_url,'') <> '') desc, created_at desc limit 1 for update;
  if found and (s.generation_status in ('running','completed') or coalesce(s.generated_reel_url,'') <> '') then
    return s.id;
  end if;
  if s.id is not null and s.generation_options->>'priorityVideoDispatchedAt' is not null then
    return s.id;
  end if;
  select decrypted_secret into token from vault.decrypted_secrets
    where name = 'asnoticias_portal_github_dispatch_token' limit 1;
  if coalesce(token,'') = '' then raise exception 'Priority video GitHub credential missing'; end if;

  level := case when p.is_breaking then 'breaking' else 'featured' end;
  media := array[p.image_url];
  if jsonb_typeof(p.editorial_meta->'sourceGalleryImages') = 'array' then
    select array_agg(distinct url) into media from (
      select p.image_url as url union all
      select jsonb_array_elements_text(p.editorial_meta->'sourceGalleryImages')
    ) a where url ~ '^https://';
  end if;
  options := jsonb_build_object(
    'mode','now', 'articleVideo',true, 'priorityVideo',true,
    'source','priority-article-video', 'generatedFromPostId',p.id,
    'articleSlug',p.slug, 'articleUrl','https://asnoticias.es/noticia/'||p.slug,
    'reelTemplate',case when p.is_breaking then 'breaking' when p.category = 'cultura' then 'culture' else 'news' end,
    'channels',jsonb_build_object('instagram_reel',true,'youtube',true,'tiktok',true,'facebook',true,'threads',true,
                                 'instagram_feed',false,'x_twitter',false,'linkedin',false)
  );
  options := options || jsonb_strip_nulls(jsonb_build_object(
    'reelTitle',p.editorial_meta->'priorityVideoBrief'->>'reelTitle',
    'reelCaption',p.editorial_meta->'priorityVideoBrief'->>'reelCaption',
    'reelNarrationOverride',p.editorial_meta->'priorityVideoBrief'->>'reelNarrationOverride'
  ));
  if s.id is null then
    insert into public.editorial_suggestions
      (title,summary,category,source_name,source_url,source_published_at,territory,score,status,reason,tags,
       content_kind,generated_post_id,generation_status,generation_options,attachment_urls,attachment_names,attachment_kinds)
    values (p.title,coalesce(p.summary,p.subtitle,p.title),p.category,'AS Noticias',
      'https://asnoticias.es/noticia/'||p.slug||'#video',now(),coalesce(p.editorial_meta->>'territory',''),100,'accepted',
      'Automatic video for approved '||level||' article, independent of article schedule.',array[level,'reels'],
      'reels',p.id,'idle',options,media,array['Fotografias del articulo'],array['image'])
    returning id into sid;
  else
    sid := s.id;
    update public.editorial_suggestions set generation_options = coalesce(generation_options,'{}')||options,
      generation_status='idle',attachment_urls=media,updated_at=now() where id=sid;
  end if;
  select net.http_post(
    url := 'https://api.github.com/repos/asnoticiasarchena/asnoticias-portal/actions/workflows/asnoticias-portal-reels.yml/dispatches',
    headers := jsonb_build_object('Authorization','Bearer '||token,'Accept','application/vnd.github+json','Content-Type','application/json'),
    body := jsonb_build_object('ref','main','inputs',jsonb_build_object('suggestion_id',sid,'dry_run','false')),
    timeout_milliseconds := 30000
  ) into request_id;
  update public.editorial_suggestions set generation_options = generation_options||jsonb_build_object(
    'priorityVideoDispatchedAt',now(),'priorityVideoRequestId',request_id),updated_at=now() where id=sid;
  return sid;
end;
$$;
revoke all on function public.ensure_priority_article_video(uuid) from public, anon, authenticated;
grant execute on function public.ensure_priority_article_video(uuid) to service_role;

create or replace function public.dispatch_priority_article_video()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.ensure_priority_article_video(new.id);
  return new;
end;
$$;
revoke all on function public.dispatch_priority_article_video() from public, anon, authenticated;
drop trigger if exists post_priority_article_video on public.posts;
create trigger post_priority_article_video after insert or update of is_breaking,is_featured,status,editorial_meta,image_url
on public.posts for each row
when (new.deleted_at is null and new.status::text in ('published','scheduled') and (new.is_breaking or new.is_featured))
execute function public.dispatch_priority_article_video();

-- Retry only rejected dispatches, never accepted/running or partly published videos.
create or replace function public.retry_priority_video_dispatches()
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare s record;
begin
  for s in select e.id,e.generated_post_id,e.generation_options from public.editorial_suggestions e
    join net._http_response r on r.id = (e.generation_options->>'priorityVideoRequestId')::bigint
    where e.generation_options->>'priorityVideo' = 'true' and e.generation_status = 'idle'
      and (r.status_code >= 400 or r.timed_out) and coalesce((e.generation_options->>'priorityVideoRetries')::int,0) < 3
      and e.updated_at < now()-interval '5 minutes'
    limit 5 for update of e skip locked
  loop
    update public.editorial_suggestions set generation_options =
      (generation_options-'priorityVideoDispatchedAt'-'priorityVideoRequestId')||jsonb_build_object(
       'priorityVideoRetries',coalesce((s.generation_options->>'priorityVideoRetries')::int,0)+1)
      where id=s.id;
    perform public.ensure_priority_article_video(s.generated_post_id);
  end loop;
end;
$$;
revoke all on function public.retry_priority_video_dispatches() from public, anon, authenticated;
select cron.schedule('retry-priority-video-dispatches','*/5 * * * *','select public.retry_priority_video_dispatches();');

create or replace function public.enqueue_portal_social_publications()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
 channels jsonb := coalesce(new.editorial_meta->'publicationChannels','{}');
 has_channels boolean := jsonb_typeof(channels)='object' and channels <> '{}';
 video_url text := coalesce(nullif(new.editorial_meta->>'generatedReelUrl',''),nullif(new.editorial_meta->>'reelUrl',''),nullif(new.editorial_meta->>'videoUrl',''),nullif(new.editorial_meta->>'publicVideoUrl',''));
 managed_video boolean;
 destination record;
begin
 if new.status::text <> 'published' or new.deleted_at is not null or coalesce(new.published_at,now()) > now()
    or new.editorial_meta->>'editorialDistribution' = 'silent'
    or new.editorial_meta->'distributionAudit'->>'status' = 'pending' then return new; end if;
 if tg_op <> 'INSERT' and old.status is not distinct from new.status
    and old.published_at is not distinct from new.published_at
    and old.is_featured is not distinct from new.is_featured
    and old.is_breaking is not distinct from new.is_breaking
    and old.editorial_meta is not distinct from new.editorial_meta then return new; end if;
 select exists(select 1 from public.editorial_suggestions where generated_post_id=new.id
   and generation_options->>'priorityVideo'='true') into managed_video;
 for destination in select * from (values
   ('instagram_feed','instagram_feed',true,true),('instagram_story','instagram_story',false,true),
   ('whatsapp_channel','whatsapp_channel',false,true),('x_twitter','x_twitter',false,true),
   ('linkedin','linkedin',true,true),('threads','threads',false,true),('facebook','facebook',true,true),
   ('youtube_video','youtube',false,false),('tiktok_video','tiktok',false,false)
 ) as x(platform,channel,featured_only,default_enabled)
 loop
   if managed_video and destination.platform in ('instagram_feed','facebook','youtube_video','tiktok_video') then continue; end if;
   if destination.featured_only and not new.is_featured then continue; end if;
   if destination.platform in ('youtube_video','tiktok_video') then
     if video_url is null or not (new.is_breaking or (has_channels and coalesce((channels->>destination.channel)::boolean,false))) then continue; end if;
   elsif has_channels and not coalesce((channels->>destination.channel)::boolean,destination.default_enabled) then continue;
   end if;
   insert into public.portal_social_publications(post_id,platform) values(new.id,destination.platform)
     on conflict(post_id,platform) do nothing;
 end loop;
 return new;
end;
$$;
