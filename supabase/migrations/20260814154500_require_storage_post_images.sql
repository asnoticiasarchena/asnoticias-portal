create or replace function public.post_image_url_is_publishable(p_image_url text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select coalesce(
    btrim(p_image_url) ~* '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/post-images/[^[:space:]]+$'
    or btrim(p_image_url) ~* '^https://portal\.oformi\.com\.br/storage/post-images/[^[:space:]]+$'
    or btrim(p_image_url) ~* '^https://portal\.oformi\.com\.br/backgrounds/formi-element-[0-9]{2}\.webp$',
    false
  );
$$;

revoke execute on function public.post_image_url_is_publishable(text) from public, anon;
grant execute on function public.post_image_url_is_publishable(text) to authenticated, service_role;
