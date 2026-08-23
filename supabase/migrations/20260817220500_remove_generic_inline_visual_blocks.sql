do $$
declare
  post_record record;
  next_content jsonb;
  next_meta jsonb;
  next_refs jsonb;
begin
  for post_record in
    select id, content, editorial_meta
    from public.posts
    where deleted_at is null
      and (
        jsonb_typeof(content) = 'array'
        or jsonb_typeof(editorial_meta) = 'object'
      )
  loop
    next_content := post_record.content;
    next_meta := coalesce(post_record.editorial_meta, '{}'::jsonb);

    if jsonb_typeof(post_record.content) = 'array' then
      select coalesce(jsonb_agg(item.value order by item.ord), '[]'::jsonb)
      into next_content
      from jsonb_array_elements(post_record.content) with ordinality as item(value, ord)
      where not (
        jsonb_typeof(item.value) = 'string'
        and btrim(item.value #>> '{}') ~* '^!\[[^]]*(refer[êe]ncia visual p[úu]blica|imagem p[úu]blica relacionada [àa] pauta|imagem relacionada pendente|imagem editorial gerada especificamente)[^]]*\]\(https?://'
      );
    end if;

    if jsonb_typeof(next_meta) = 'object' and jsonb_typeof(next_meta -> 'visualReferences') = 'array' then
      select coalesce(jsonb_agg(ref.value), '[]'::jsonb)
      into next_refs
      from jsonb_array_elements(next_meta -> 'visualReferences') as ref(value)
      where not (
        (coalesce(ref.value ->> 'caption', '') || ' ' || coalesce(ref.value ->> 'label', '')) ~*
        '(refer[êe]ncia visual p[úu]blica citada pela fonte|imagem p[úu]blica relacionada [àa] pauta)'
      );

      if jsonb_array_length(next_refs) = 0 then
        next_meta := next_meta - 'visualReferences';
      else
        next_meta := jsonb_set(next_meta, '{visualReferences}', next_refs, true);
      end if;
    end if;

    if next_content is distinct from post_record.content
      or next_meta is distinct from coalesce(post_record.editorial_meta, '{}'::jsonb)
    then
      update public.posts
      set content = next_content,
          editorial_meta = next_meta,
          updated_at = now()
      where id = post_record.id;
    end if;
  end loop;
end $$;
