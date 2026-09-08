-- Cover foreign keys reported by the Supabase performance advisor.
-- These indexes keep relationship updates/deletes from scanning whole tables.

create index if not exists ad_click_events_user_id_fk_idx
on public.ad_click_events(user_id);

create index if not exists editorial_login_codes_user_id_fk_idx
on public.editorial_login_codes(user_id);

create index if not exists post_comment_likes_user_id_fk_idx
on public.post_comment_likes(user_id);

create index if not exists post_comments_parent_id_fk_idx
on public.post_comments(parent_id);

create index if not exists post_notifications_subscriber_id_fk_idx
on public.post_notifications(subscriber_id);

create index if not exists post_view_daily_post_id_fk_idx
on public.post_view_daily(post_id);

create index if not exists posts_author_id_fk_idx
on public.posts(author_id);

create index if not exists public_news_suggestions_published_post_id_fk_idx
on public.public_news_suggestions(published_post_id);
