update public.editorial_suggestions
set
  status = 'archived',
  updated_at = now()
where status = 'new'
  and (
    title ~* '\y(arma blanca|fiesta blanca|blanca li|do[ñn]a blanca|carta blanca|marca blanca|ropa blanca)\y'
    or title ~* '\y(cartagena|lorca|alcantarilla|san javier|san pedro del pinatar|yecla|jumilla|mazarr[oó]n|[aá]guilas|totana|alhama de murcia|torre pacheco|fuente [aá]lamo|caravaca|bullas|moratalla|ceheg[ií]n|mula|pliego|campos del r[ií]o|las torres de cotillas|santomera|beniel|los alc[aá]zares|la uni[oó]n|librilla|fortuna|ca[ñn]ada gallego|matalasca[ñn]as|huelva|cantabria|santander|buenavista de valdavia|jorquera|salto|malague[ñn]o|san juan)\y'
  )
  and title !~* '\y(archena|valle de ricote|ricote|villanueva del r[ií]o segura|oj[oó]s|ulea|blanca murcia|blanca regi[oó]n de murcia|abar[aá]n|cieza|molina de segura|ceut[ií]|alguazas|lorqu[ií]|vega media|murcia ciudad|ayuntamiento de murcia|municipio de murcia)\y';
