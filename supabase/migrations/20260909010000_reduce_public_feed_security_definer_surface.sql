-- Keep public feed RPCs behind normal RLS instead of SECURITY DEFINER.
-- These functions only read published posts, which already have anon/authenticated SELECT policies.

alter function public.get_published_posts_feed()
security invoker;

alter function public.get_public_author_posts(uuid)
security invoker;
