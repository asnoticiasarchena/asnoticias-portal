update public.posts
set
  is_breaking = (
    lower(coalesce(editorial_meta->>'relevance', '')) = 'urgente'
    or lower(coalesce(editorial_meta->>'impactLevel', editorial_meta->>'impact_level', '')) = 'muito alto'
  ),
  is_featured = (
    lower(coalesce(editorial_meta->>'relevance', '')) in (
      'urgente',
      'muito alta relevância',
      'muito alta relevancia'
    )
    or lower(coalesce(editorial_meta->>'impactLevel', editorial_meta->>'impact_level', '')) = 'muito alto'
  )
where source_kind = 'automation'
  and deleted_at is null;
