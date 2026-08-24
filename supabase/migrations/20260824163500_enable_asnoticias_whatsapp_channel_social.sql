do $$
begin
  if exists (
    select 1
    from pg_constraint
    where conname = 'portal_social_publications_platform_check'
      and conrelid = 'public.portal_social_publications'::regclass
  ) then
    alter table public.portal_social_publications
      drop constraint portal_social_publications_platform_check;
  end if;
end $$;

alter table public.portal_social_publications
  add constraint portal_social_publications_platform_check
  check (platform in ('instagram_feed', 'instagram_story', 'whatsapp_channel'));

create or replace function public.enqueue_portal_social_publications()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'published'::public.post_status
     and new.deleted_at is null
     and coalesce(new.published_at, now()) <= now()
     and (
       tg_op = 'INSERT'
       or old.status is distinct from new.status
       or old.published_at is distinct from new.published_at
     ) then
    insert into public.portal_social_publications (post_id, platform)
    values
      (new.id, 'instagram_feed'),
      (new.id, 'instagram_story'),
      (new.id, 'whatsapp_channel')
    on conflict (post_id, platform) do nothing;
  end if;

  return new;
end;
$$;
