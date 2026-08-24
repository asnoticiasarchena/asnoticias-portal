update public.editorial_suggestions
set
  status = 'archived',
  updated_at = now()
where status = 'new'
  and (
    source_published_at is null
    or source_published_at < now() - interval '7 days'
  );
