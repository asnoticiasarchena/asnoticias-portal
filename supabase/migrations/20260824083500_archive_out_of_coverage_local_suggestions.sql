update public.editorial_suggestions
set
  status = 'archived',
  updated_at = now()
where status = 'new'
  and territory = 'Región de Murcia'
  and title ~* '\y(cartagena|lorca|alcantarilla|san javier|san pedro del pinatar|yecla|jumilla|mazarr[oó]n|[aá]guilas|totana|alhama de murcia|torre pacheco|fuente [aá]lamo|caravaca|bullas|moratalla|ceheg[ií]n|mula|pliego|campos del r[ií]o|las torres de cotillas|santomera|beniel|los alc[aá]zares|la uni[oó]n)\y'
  and title !~* '\y(regi[oó]n de murcia|carm|asamblea regional|gobierno regional|l[oó]pez miras|sanidad|educaci[oó]n|transportes|carreteras|protecci[oó]n civil|112|meteorolog[ií]a|alerta|turismo regional|empleo regional|ayudas regionales|comunidad aut[oó]noma|terremoto|se[ií]smo|dana|inundaci[oó]n|incendio forestal|alerta roja|emergencia nacional|papa|vaticano|gobierno de espa[ñn]a|boe|estado de alarma|guardia civil|polic[ií]a nacional)\y';
