alter table public.posts alter column category set default 'noticias'::public.post_category;
alter table public.editorial_suggestions alter column category set default 'noticias';

