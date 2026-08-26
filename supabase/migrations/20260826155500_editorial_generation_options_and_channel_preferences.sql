alter table public.editorial_suggestions
  add column if not exists generation_options jsonb not null default '{}'::jsonb;

create index if not exists editorial_suggestions_generation_options_gin
  on public.editorial_suggestions using gin (generation_options);

create or replace function public.enqueue_portal_social_publications()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  channels jsonb := coalesce(new.editorial_meta->'publicationChannels', '{}'::jsonb);
  has_channels boolean := jsonb_typeof(channels) = 'object' and channels <> '{}'::jsonb;
begin
  if new.status = 'published'::public.post_status
     and new.deleted_at is null
     and coalesce(new.published_at, now()) <= now()
     and (
       tg_op = 'INSERT'
       or old.status is distinct from new.status
       or old.published_at is distinct from new.published_at
     ) then
    if (not has_channels) or coalesce((channels->>'instagram_feed')::boolean, true) then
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
  end if;

  return new;
end;
$$;
