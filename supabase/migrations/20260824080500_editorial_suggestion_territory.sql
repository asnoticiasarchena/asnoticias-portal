alter table public.editorial_suggestions
  add column if not exists territory text not null default '';

update public.editorial_suggestions
set territory = case
  when concat_ws(' ', title, source_name, reason) ~* '\marchena\M' then 'Archena'
  when concat_ws(' ', title, source_name, reason) ~* 'valle de ricote|ricote|villanueva del r[ií]o segura|oj[oó]s|ulea|blanca|abar[aá]n|cieza' then 'Valle de Ricote'
  when concat_ws(' ', title, source_name, reason) ~* 'molina de segura' then 'Molina de Segura'
  when concat_ws(' ', title, source_name, reason) ~* 'ceut[ií]|alguazas|lorqu[ií]|vega media' then 'Vega Media del Segura'
  when concat_ws(' ', title, source_name, reason) ~* 'ayuntamiento de murcia|murcia ciudad|municipio de murcia' then 'Murcia ciudad'
  when concat_ws(' ', title, source_name, reason) ~* 'regi[oó]n de murcia|carm|112 regi[oó]n|murcia' then 'Región de Murcia'
  when concat_ws(' ', title, source_name, reason) ~* 'europa|uni[oó]n europea|bruselas|comisi[oó]n europea' then 'Europa'
  when concat_ws(' ', title, source_name, reason) ~* 'espa[ñn]a|madrid|barcelona|boe|gobierno de espa[ñn]a' then 'España'
  else 'Sin territorio'
end
where coalesce(territory, '') = '';

create index if not exists editorial_suggestions_territory_idx
  on public.editorial_suggestions (territory, status, source_published_at desc);

update public.editorial_suggestions
set
  status = 'archived',
  updated_at = now()
where status = 'new'
  and territory in ('', 'Sin territorio');
