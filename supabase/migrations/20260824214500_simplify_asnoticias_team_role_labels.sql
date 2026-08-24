update public.editorial_profiles
set job_title = case
  when job_title in ('Administrador AS Noticias', 'Admin AS Noticias') then 'Administrador'
  when job_title = 'Editor AS Noticias' then 'Editor'
  when job_title in ('Colaborador AS Noticias', 'Colaborador editorial') then 'Colaborador'
  when job_title in ('Cuenta AS Noticias', 'Conta AS Noticias') then 'Lector'
  else job_title
end
where job_title in (
  'Administrador AS Noticias',
  'Admin AS Noticias',
  'Editor AS Noticias',
  'Colaborador AS Noticias',
  'Colaborador editorial',
  'Cuenta AS Noticias',
  'Conta AS Noticias'
);

update public.users
set profession = case
  when profession in ('Administrador AS Noticias', 'Admin AS Noticias') then 'Administrador'
  when profession = 'Editor AS Noticias' then 'Editor'
  when profession in ('Colaborador AS Noticias', 'Colaborador editorial') then 'Colaborador'
  when profession in ('Cuenta AS Noticias', 'Conta AS Noticias') then 'Lector'
  else profession
end
where profession in (
  'Administrador AS Noticias',
  'Admin AS Noticias',
  'Editor AS Noticias',
  'Colaborador AS Noticias',
  'Colaborador editorial',
  'Cuenta AS Noticias',
  'Conta AS Noticias'
);
