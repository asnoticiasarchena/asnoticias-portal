create or replace function public.asnoticias_primary_source_key(
  p_title text,
  p_summary text,
  p_editorial_meta jsonb
)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  cinema_key text := public.asnoticias_archena_cinema_movie_key(p_title, p_summary, p_editorial_meta);
  raw_url text := lower(btrim(coalesce(p_editorial_meta->>'primaryUrl', '')));
  clean_url text;
begin
  if cinema_key is not null then
    return cinema_key;
  end if;

  if raw_url = '' then
    return null;
  end if;

  clean_url := regexp_replace(raw_url, '[?#].*$', '', 'g');
  clean_url := regexp_replace(clean_url, '^https?://(www\.)?', '', 'i');
  clean_url := regexp_replace(clean_url, '/+$', '', 'g');

  if length(clean_url) < 18 then
    return null;
  end if;

  if clean_url ~* '(^|/)(tag|tags|categoria|category|autor|author|buscar|search|feed|rss|page)(/|$)' then
    return null;
  end if;

  return 'source:' || clean_url;
end;
$$;

create or replace function public.asnoticias_active_post_topic_key(
  p_title text,
  p_summary text,
  p_category public.post_category,
  p_tags text[],
  p_editorial_meta jsonb
)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  source_key text := public.asnoticias_primary_source_key(p_title, p_summary, p_editorial_meta);
  territory text := regexp_replace(public.asnoticias_normalize_topic_text(coalesce(p_editorial_meta->>'territory', '')), '\s+', '-', 'g');
  normalized text := public.asnoticias_normalize_topic_text(
    regexp_replace(
      concat_ws(' ', p_title, p_summary, array_to_string(coalesce(p_tags, array[]::text[]), ' ')),
      'https?://\S+',
      ' ',
      'gi'
    )
  );
  topic_tokens text[];
  generic_tokens text[] := array[
    'noticia','noticias','actualidad','region','regional','murcia','espana','europa','archena','ayuntamiento',
    'abaran','blanca','cieza','ricote','ojos','ulea','villanueva','ceuti','lorqui','molina','segura','alguazas','torres','cotillas',
    'municipio','municipal','local','vecinos','vecinas','nuevo','nueva','nuevos','nuevas','hoy','ayer','manana',
    'lunes','martes','miercoles','jueves','viernes','sabado','domingo','enero','febrero','marzo','abril','mayo',
    'junio','julio','agosto','septiembre','octubre','noviembre','diciembre','anuncia','anunciado','presenta',
    'presentado','programa','programado','programada','abre','abierto','abierta','celebra','celebrado','celebrada',
    'impulsa','refuerza','destaca','informa','segun','según','para','por','con','del','los','las','una','uno',
    'este','esta','estos','estas','desde','hasta','sobre','tras','ante','dentro','fuera','sera','será'
  ];
begin
  select array_agg(token order by token)
    into topic_tokens
  from (
    select distinct token
    from regexp_split_to_table(normalized, '\s+') as token
    where length(token) >= 4
      and token <> all(generic_tokens)
      and token !~ '^[0-9]+$'
    order by token
    limit 12
  ) tokenized;

  if coalesce(array_length(topic_tokens, 1), 0) >= 4
    and exists (select 1 from unnest(topic_tokens) as token where length(token) >= 7)
  then
    return 'topic:'
      || coalesce(p_category::text, 'noticias')
      || ':'
      || coalesce(nullif(territory, ''), 'sin-territorio')
      || ':'
      || array_to_string(topic_tokens, '-');
  end if;

  return source_key;
end;
$$;

create or replace function public.prevent_duplicate_active_post_topic()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  new_topic_key text;
  new_source_key text;
  existing_title text;
begin
  new_topic_key := public.asnoticias_active_post_topic_key(new.title, new.summary, new.category, new.tags, new.editorial_meta);
  new_source_key := public.asnoticias_primary_source_key(new.title, new.summary, new.editorial_meta);

  if new.deleted_at is null
    and new.status in (
      'draft'::public.post_status,
      'pending_review'::public.post_status,
      'scheduled'::public.post_status,
      'published'::public.post_status
    )
    and (new_topic_key is not null or new_source_key is not null)
  then
    select post.title
      into existing_title
    from public.posts post
    where post.id <> new.id
      and post.deleted_at is null
      and post.status in (
        'draft'::public.post_status,
        'pending_review'::public.post_status,
        'scheduled'::public.post_status,
        'published'::public.post_status
      )
      and coalesce(post.published_at, post.created_at) >= now() - interval '120 days'
      and (
        (
          new_topic_key is not null
          and public.asnoticias_active_post_topic_key(post.title, post.summary, post.category, post.tags, post.editorial_meta) = new_topic_key
        )
        or (
          new_source_key is not null
          and public.asnoticias_primary_source_key(post.title, post.summary, post.editorial_meta) = new_source_key
        )
      )
    order by coalesce(post.published_at, post.created_at) desc
    limit 1;

    if existing_title is not null then
      raise exception 'duplicate_active_post_topic: "%"', existing_title;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists posts_prevent_duplicate_active_topic on public.posts;
create trigger posts_prevent_duplicate_active_topic
before insert or update of status, title, summary, category, tags, editorial_meta, deleted_at on public.posts
for each row execute function public.prevent_duplicate_active_post_topic();

revoke execute on function public.asnoticias_primary_source_key(text, text, jsonb) from public, anon;
revoke execute on function public.asnoticias_active_post_topic_key(text, text, public.post_category, text[], jsonb) from public, anon;
revoke execute on function public.prevent_duplicate_active_post_topic() from public, anon, authenticated;
grant execute on function public.asnoticias_primary_source_key(text, text, jsonb) to authenticated, service_role;
grant execute on function public.asnoticias_active_post_topic_key(text, text, public.post_category, text[], jsonb) to authenticated, service_role;
grant execute on function public.prevent_duplicate_active_post_topic() to service_role;
