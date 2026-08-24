update public.editorial_suggestions
set
  status = 'archived',
  updated_at = now()
where status = 'new'
  and territory = 'Región de Murcia'
  and title !~* '\y(regi[oó]n de murcia|carm|asamblea regional|gobierno regional|l[oó]pez miras|sanidad regional|educaci[oó]n regional|transporte regional|transportes regionales|carreteras regionales|protecci[oó]n civil|112|meteorolog[ií]a|alerta|turismo regional|empleo regional|ayudas regionales|comunidad aut[oó]noma)\y'
  and title !~* '\y(archena|valle de ricote|ricote|villanueva del r[ií]o segura|oj[oó]s|ulea|blanca|abar[aá]n|cieza|molina de segura|ceut[ií]|alguazas|lorqu[ií]|vega media|murcia ciudad|ayuntamiento de murcia|municipio de murcia)\y'
  and title !~* '\y(terremoto|se[ií]smo|dana|inundaci[oó]n|incendio forestal|alerta roja|emergencia nacional|papa|vaticano|gobierno de espa[ñn]a|boe|estado de alarma|guardia civil|polic[ií]a nacional)\y';
