alter type public.editorial_role add value if not exists 'partner';

alter type public.post_status add value if not exists 'pending_review';
alter type public.post_status add value if not exists 'rejected';
alter type public.post_status add value if not exists 'cancelled';
