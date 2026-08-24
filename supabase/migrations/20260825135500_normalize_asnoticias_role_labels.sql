update public.editorial_profiles
set job_title = case
  when job_title in ('Administrador AS Noticias', 'Admin AS Noticias') then 'Administrador'
  when job_title in ('Colaborador', 'Colaborador AS Noticias', 'Colaborador editorial') then 'Parceiro'
  when job_title in ('Cuenta AS Noticias', 'Conta AS Noticias', 'Lector AS Noticias', 'Lector') then 'Leitor'
  else job_title
end
where job_title in (
  'Administrador AS Noticias',
  'Admin AS Noticias',
  'Colaborador',
  'Colaborador AS Noticias',
  'Colaborador editorial',
  'Cuenta AS Noticias',
  'Conta AS Noticias',
  'Lector AS Noticias',
  'Lector'
);

update public.users
set profession = case
  when profession in ('Administrador AS Noticias', 'Admin AS Noticias') then 'Administrador'
  when profession in ('Colaborador', 'Colaborador AS Noticias', 'Colaborador editorial') then 'Parceiro'
  when profession in ('Cuenta AS Noticias', 'Conta AS Noticias', 'Lector AS Noticias', 'Lector') then 'Leitor'
  else profession
end
where profession in (
  'Administrador AS Noticias',
  'Admin AS Noticias',
  'Colaborador',
  'Colaborador AS Noticias',
  'Colaborador editorial',
  'Cuenta AS Noticias',
  'Conta AS Noticias',
  'Lector AS Noticias',
  'Lector'
);
