update public.editorial_profiles
set job_title = 'Parceiro'
where job_title in ('Colaborador', 'Colaborador AS Noticias', 'Colaborador editorial');

update public.users
set profession = 'Parceiro'
where profession in ('Colaborador', 'Colaborador AS Noticias', 'Colaborador editorial');
