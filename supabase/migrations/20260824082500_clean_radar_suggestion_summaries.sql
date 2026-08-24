update public.editorial_suggestions
set
  summary = trim(
    concat(
      title,
      case
        when coalesce(nullif(territory, ''), '') <> ''
          and lower(title) not like '%' || lower(territory) || '%'
        then concat(' en ', territory)
        else ''
      end,
      case when coalesce(nullif(source_name, ''), '') <> '' then concat(' según ', source_name) else '' end,
      '.'
    )
  ),
  updated_at = now()
where status = 'new'
  and title <> '';
