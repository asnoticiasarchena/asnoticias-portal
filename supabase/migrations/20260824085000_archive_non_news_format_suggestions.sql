update public.editorial_suggestions
set
  status = 'archived',
  updated_at = now()
where status = 'new'
  and title ~* '\y(t[0-9]{2}c[0-9]+|podcast|episodio|programa completo|tertulia|magazine)\y';
