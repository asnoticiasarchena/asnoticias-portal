update public.editorial_suggestions
set
  status = 'archived',
  updated_at = now()
where status = 'new'
  and (
    title like '%�%'
    or summary like '%�%'
    or reason like '%�%'
  );
