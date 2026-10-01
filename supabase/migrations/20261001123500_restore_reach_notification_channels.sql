create or replace function public.asnoticias_post_notifications_enabled(
  meta jsonb,
  featured boolean default false,
  breaking boolean default false
)
returns boolean
language plpgsql
immutable
set search_path = public
as $$
declare
  distribution text := lower(trim(coalesce(meta->>'editorialDistribution', '')));
  audit_status text := lower(coalesce(meta#>>'{distributionAudit,status}', ''));
  decision text := lower(coalesce(meta#>>'{distributionAudit,decision}', ''));
  channels jsonb := meta->'publicationChannels';
begin
  -- Automatic first-pass publication remains quiet until its reach is decided.
  if audit_status in ('pending', 'running')
    or meta#>>'{publicationClassification,pendingReachAudit}' = 'true' then
    return false;
  end if;

  if distribution in ('silent', 'silenced', 'portal_only', 'portal_only_no_notifications') then
    return false;
  elsif distribution in ('basic', 'basic_no_feed', 'normal', 'featured', 'featured_feed', 'breaking', 'full') then
    return true;
  end if;

  if audit_status = 'completed' then
    if decision in ('silent', 'archive') then return false; end if;
    if decision in ('basic', 'normal', 'featured', 'breaking') then return true; end if;
  end if;

  if meta->>'manualPublicationMode' = 'portal_only_immediate' then return false; end if;
  if coalesce(featured, false) or coalesce(breaking, false) then return true; end if;

  -- Preserve legacy fully muted articles, but not approval-stage placeholders.
  if jsonb_typeof(channels) = 'object'
    and channels @> '{"email":false,"push":false}'::jsonb
    and coalesce(meta->>'publicationMode', '') not in ('review', 'pending_review')
    and not exists (select 1 from jsonb_each(channels) c where c.value = 'true'::jsonb) then
    return false;
  end if;
  return true;
end;
$$;

create or replace function public.normalize_post_notification_channels()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  meta jsonb := case when jsonb_typeof(new.editorial_meta) = 'object' then new.editorial_meta else '{}'::jsonb end;
  channels jsonb;
  enabled boolean;
begin
  enabled := public.asnoticias_post_notifications_enabled(meta, new.is_featured, new.is_breaking);
  channels := case when jsonb_typeof(meta->'publicationChannels') = 'object' then meta->'publicationChannels' else '{}'::jsonb end;
  new.editorial_meta := jsonb_set(meta, '{publicationChannels}', channels || jsonb_build_object('email', enabled, 'push', enabled));
  return new;
end;
$$;

drop trigger if exists posts_normalize_notification_channels on public.posts;
create trigger posts_normalize_notification_channels
before insert or update of editorial_meta, status, is_featured, is_breaking on public.posts
for each row execute function public.normalize_post_notification_channels();

-- Repair unpublished items only. Do not notify or redistribute the archive.
update public.posts
set editorial_meta = coalesce(editorial_meta, '{}'::jsonb)
where deleted_at is null
  and status in ('draft', 'pending_review', 'scheduled')
  and (
    editorial_meta#>'{publicationChannels,email}' is distinct from to_jsonb(public.asnoticias_post_notifications_enabled(editorial_meta, is_featured, is_breaking))
    or editorial_meta#>'{publicationChannels,push}' is distinct from to_jsonb(public.asnoticias_post_notifications_enabled(editorial_meta, is_featured, is_breaking))
  );
