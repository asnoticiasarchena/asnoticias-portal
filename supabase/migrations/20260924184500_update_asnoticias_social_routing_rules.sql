create or replace function public.enqueue_portal_social_publications()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  channels jsonb := coalesce(new.editorial_meta->'publicationChannels', '{}'::jsonb);
  has_channels boolean := jsonb_typeof(channels) = 'object' and channels <> '{}'::jsonb;
  video_url text := coalesce(
    nullif(new.editorial_meta->>'generatedReelUrl', ''),
    nullif(new.editorial_meta->>'reelUrl', ''),
    nullif(new.editorial_meta->>'videoUrl', ''),
    nullif(new.editorial_meta->>'publicVideoUrl', '')
  );
begin
  if new.status = 'published'::public.post_status
     and new.deleted_at is null
     and coalesce(new.published_at, now()) <= now()
     and (
       tg_op = 'INSERT'
       or old.status is distinct from new.status
       or old.published_at is distinct from new.published_at
       or old.is_featured is distinct from new.is_featured
     ) then
    if new.is_featured and ((not has_channels) or coalesce((channels->>'instagram_feed')::boolean, true)) then
      insert into public.portal_social_publications (post_id, platform)
      values (new.id, 'instagram_feed')
      on conflict (post_id, platform) do nothing;
    end if;

    if (not has_channels) or coalesce((channels->>'instagram_story')::boolean, true) then
      insert into public.portal_social_publications (post_id, platform)
      values (new.id, 'instagram_story')
      on conflict (post_id, platform) do nothing;
    end if;

    if (not has_channels) or coalesce((channels->>'whatsapp_channel')::boolean, true) then
      insert into public.portal_social_publications (post_id, platform)
      values (new.id, 'whatsapp_channel')
      on conflict (post_id, platform) do nothing;
    end if;

    if (not has_channels) or coalesce((channels->>'x_twitter')::boolean, true) then
      insert into public.portal_social_publications (post_id, platform)
      values (new.id, 'x_twitter')
      on conflict (post_id, platform) do nothing;
    end if;

    if (not has_channels) or coalesce((channels->>'linkedin')::boolean, true) then
      insert into public.portal_social_publications (post_id, platform)
      values (new.id, 'linkedin')
      on conflict (post_id, platform) do nothing;
    end if;

    if (not has_channels) or coalesce((channels->>'threads')::boolean, true) then
      insert into public.portal_social_publications (post_id, platform)
      values (new.id, 'threads')
      on conflict (post_id, platform) do nothing;
    end if;

    if new.is_featured and ((not has_channels) or coalesce((channels->>'facebook')::boolean, true)) then
      insert into public.portal_social_publications (post_id, platform)
      values (new.id, 'facebook')
      on conflict (post_id, platform) do nothing;
    end if;

    if video_url is not null and has_channels and coalesce((channels->>'youtube')::boolean, false) then
      insert into public.portal_social_publications (post_id, platform)
      values (new.id, 'youtube_video')
      on conflict (post_id, platform) do nothing;
    end if;

    if video_url is not null and has_channels and coalesce((channels->>'tiktok')::boolean, false) then
      insert into public.portal_social_publications (post_id, platform)
      values (new.id, 'tiktok_video')
      on conflict (post_id, platform) do nothing;
    end if;
  end if;

  return new;
end;
$$;

revoke execute on function public.enqueue_portal_social_publications() from public, anon, authenticated;
grant execute on function public.enqueue_portal_social_publications() to service_role;

drop trigger if exists posts_enqueue_portal_social_publications on public.posts;
create trigger posts_enqueue_portal_social_publications
after insert or update of status, published_at, deleted_at, is_featured on public.posts
for each row execute function public.enqueue_portal_social_publications();
