update public.editorial_suggestions
set
  status = 'archived',
  updated_at = now()
where status = 'new'
  and title ~* '^(la\s*7\s*noticias|regi[oó]n de murcia noticias|informativos?|bolet[ií]n|edici[oó]n\s+(matinal|tarde|mediod[ií]a)|noticias\s*\([^)]*\))\y';
