with metadata as (
  select
    p.id,
    p.title,
    p.category::text as category,
    case p.category::text
      when 'economia' then 'economia'
      when 'empresas' then 'empresas'
      when 'geopolitica' then 'geopolitica'
      when 'opiniao' then 'opiniao'
      else 'mercados'
    end as category_label,
    case p.category::text
      when 'economia' then array['Branding', 'Marca', 'Reputacao', 'Estrategia']::text[]
      when 'empresas' then array['Design', 'Produto', 'Experiencia', 'Identidade']::text[]
      when 'geopolitica' then array['Tecnologia', 'IA', 'Plataformas', 'Dados']::text[]
      when 'opiniao' then array['Opiniao', 'Analise', 'Criatividade']::text[]
      else array['Marketing', 'Publicidade', 'Conteudo', 'Cultura digital']::text[]
    end as base_tags,
    case
      when jsonb_typeof(p.editorial_meta->'impactedAssets') = 'array' then (
        select coalesce(array_agg(left(nullif(btrim(value), ''), 42)), array[]::text[])
        from jsonb_array_elements_text(p.editorial_meta->'impactedAssets') as value
      )
      else array[]::text[]
    end as impacted_tags,
    case
      when jsonb_typeof(p.editorial_meta->'affectedMarkets') = 'array' then (
        select coalesce(array_agg(left(nullif(btrim(value), ''), 42)), array[]::text[])
        from jsonb_array_elements_text(p.editorial_meta->'affectedMarkets') as value
      )
      else array[]::text[]
    end as market_tags
  from public.posts p
  where p.source_kind = 'automation'
    and p.deleted_at is null
)
update public.posts p
set
  tags = case
    when coalesce(cardinality(p.tags), 0) = 0 then (
      select coalesce(array_agg(tag order by first_ord), array[]::text[])
      from (
        select tag, min(ord) as first_ord
        from unnest(m.base_tags || m.impacted_tags || m.market_tags) with ordinality as tags(tag, ord)
        where nullif(btrim(tag), '') is not null
        group by tag
        order by min(ord)
        limit 10
      ) clean_tags
    )
    else p.tags
  end,
  image_alt = case
    when nullif(btrim(p.image_alt), '') is null or p.image_alt = p.title
      then 'Imagem editorial da materia ' || p.title || ' no AS Noticias, sobre ' || m.category_label
    else p.image_alt
  end,
  image_caption = case
    when nullif(btrim(p.image_caption), '') is null
      then 'Leitura visual do AS Noticias para a materia "' || p.title || '", com foco em ' || m.category_label || ' e impacto criativo.'
    else p.image_caption
  end,
  updated_at = now()
from metadata m
where p.id = m.id
  and (
    coalesce(cardinality(p.tags), 0) = 0
    or nullif(btrim(p.image_alt), '') is null
    or p.image_alt = p.title
    or nullif(btrim(p.image_caption), '') is null
  );
