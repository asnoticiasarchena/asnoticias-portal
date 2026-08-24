update public.editorial_suggestions
set
  status = 'archived',
  updated_at = now()
where status = 'new'
  and (
    source_published_at is null
    or source_published_at < (date_trunc('day', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid')
  );
