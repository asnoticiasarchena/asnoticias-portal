create or replace function public.asnoticias_normalize_topic_text(p_text text)
returns text
language sql
immutable
set search_path = public
as $$
  select regexp_replace(
    translate(
      lower(coalesce(p_text, '')),
      'áàäâãéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ',
      'aaaaaeeeeiiiiooooouuuuncaaaaaeeeeiiiiooooouuuunc'
    ),
    '[^a-z0-9?&#=\s-]+',
    ' ',
    'g'
  );
$$;

create or replace function public.asnoticias_archena_cinema_movie_key(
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
  raw_text text := coalesce(p_title, '') || ' ' || coalesce(p_summary, '') || ' ' || coalesce(p_editorial_meta->>'primaryUrl', '');
  raw_url_text text := lower(coalesce(p_editorial_meta->>'primaryUrl', ''));
  normalized text := public.asnoticias_normalize_topic_text(regexp_replace(raw_text, 'https?://\S+', ' ', 'gi'));
  url_movie text;
  token text;
  movie_tokens text[] := array[]::text[];
  generic_tokens text[] := array[
    'cine','verano','archena','cinearoca','aroca','cartelera','pelicula','peliculas','film','largometraje',
    'proyecta','programa','programada','programado','figura','llega','sesion','pase','martes','miercoles',
    'jueves','viernes','sabado','domingo','lunes','septiembre','octubre','noviembre','diciembre','enero',
    'febrero','marzo','abril','mayo','junio','julio','agosto','este','esta','para','las','los','una','uno',
    'del','al','con','por','desde','hasta','hoy','manana','tarde','noche','00','22','tiene','prevista',
    'previsto','preve','prevé','proyeccion','proyección','segun','según','publicada','publicado',
    'incluye','incluida','incluido','abierta','abierto','publico','público','nuevo','nueva','nuevos','nuevas'
  ];
begin
  if normalized !~ '\mcine\M' or normalized !~ '\mverano\M' or normalized !~ '\marchena\M' then
    return null;
  end if;

  url_movie := substring(raw_url_text from '[?&#]movie=([a-z0-9-]+)');
  if coalesce(url_movie, '') <> '' and url_movie !~* '(cartelera|empty|placeholder)' then
    return 'archena-cine-verano-' || regexp_replace(url_movie, '(^-+|-+$)', '', 'g');
  end if;

  foreach token in array regexp_split_to_array(normalized, '\s+') loop
    token := regexp_replace(token, '(^-+|-+$)', '', 'g');
    if length(token) >= 3
      and token <> all(generic_tokens)
      and token <> all(movie_tokens)
      and token !~ '^[0-9]+$'
    then
      movie_tokens := movie_tokens || token;
    end if;
    exit when array_length(movie_tokens, 1) >= 6;
  end loop;

  if coalesce(array_length(movie_tokens, 1), 0) = 0 then
    return null;
  end if;

  return 'archena-cine-verano-' || array_to_string(movie_tokens, '-');
end;
$$;

create or replace function public.prevent_duplicate_archena_cinema_movie_post()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  new_key text;
  existing_title text;
begin
  new_key := public.asnoticias_archena_cinema_movie_key(new.title, new.summary, new.editorial_meta);

  if new.deleted_at is null
    and new.status in (
      'draft'::public.post_status,
      'pending_review'::public.post_status,
      'scheduled'::public.post_status,
      'published'::public.post_status
    )
    and new_key is not null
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
      and public.asnoticias_archena_cinema_movie_key(post.title, post.summary, post.editorial_meta) = new_key
    limit 1;

    if existing_title is not null then
      raise exception 'duplicate_archena_cine_verano_movie: "%"', existing_title;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists posts_prevent_duplicate_archena_cinema_movie on public.posts;
create trigger posts_prevent_duplicate_archena_cinema_movie
before insert or update of status, title, summary, editorial_meta, deleted_at on public.posts
for each row execute function public.prevent_duplicate_archena_cinema_movie_post();

revoke execute on function public.asnoticias_normalize_topic_text(text) from public, anon;
revoke execute on function public.asnoticias_archena_cinema_movie_key(text, text, jsonb) from public, anon;
revoke execute on function public.prevent_duplicate_archena_cinema_movie_post() from public, anon, authenticated;
grant execute on function public.asnoticias_normalize_topic_text(text) to authenticated, service_role;
grant execute on function public.asnoticias_archena_cinema_movie_key(text, text, jsonb) to authenticated, service_role;
grant execute on function public.prevent_duplicate_archena_cinema_movie_post() to service_role;
