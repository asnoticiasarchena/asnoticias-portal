create table if not exists public.reader_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text,
  avatar_url text,
  bio text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_slug text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  parent_id uuid references public.post_comments(id) on delete cascade,
  body text not null check (char_length(body) between 2 and 1200),
  status text not null default 'active' check (status in ('active', 'deleted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.post_comment_likes (
  id uuid primary key default gen_random_uuid(),
  comment_id uuid not null references public.post_comments(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (comment_id, user_id)
);

create table if not exists public.post_likes (
  id uuid primary key default gen_random_uuid(),
  post_slug text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (post_slug, user_id)
);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists reader_profiles_touch_updated_at on public.reader_profiles;
create trigger reader_profiles_touch_updated_at
before update on public.reader_profiles
for each row execute function public.set_updated_at();

drop trigger if exists post_comments_touch_updated_at on public.post_comments;
create trigger post_comments_touch_updated_at
before update on public.post_comments
for each row execute function public.set_updated_at();

create index if not exists post_comments_post_slug_idx on public.post_comments(post_slug, created_at);
create index if not exists post_comments_user_id_idx on public.post_comments(user_id, created_at desc);
create index if not exists post_likes_post_slug_idx on public.post_likes(post_slug);
create index if not exists post_likes_user_id_idx on public.post_likes(user_id, created_at desc);

alter table public.reader_profiles enable row level security;
alter table public.post_comments enable row level security;
alter table public.post_comment_likes enable row level security;
alter table public.post_likes enable row level security;

drop policy if exists "Readers view profiles" on public.reader_profiles;
create policy "Readers view profiles"
on public.reader_profiles for select
to authenticated
using (true);

drop policy if exists "Readers create own profile" on public.reader_profiles;
create policy "Readers create own profile"
on public.reader_profiles for insert
to authenticated
with check (id = auth.uid());

drop policy if exists "Readers update own profile" on public.reader_profiles;
create policy "Readers update own profile"
on public.reader_profiles for update
to authenticated
using (id = auth.uid())
with check (id = auth.uid());

drop policy if exists "Readers view active comments" on public.post_comments;
create policy "Readers view active comments"
on public.post_comments for select
to authenticated
using (status = 'active');

drop policy if exists "Readers create own comments" on public.post_comments;
create policy "Readers create own comments"
on public.post_comments for insert
to authenticated
with check (user_id = auth.uid() and status = 'active');

drop policy if exists "Readers update own comments" on public.post_comments;
create policy "Readers update own comments"
on public.post_comments for update
to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

drop policy if exists "Readers view comment likes" on public.post_comment_likes;
create policy "Readers view comment likes"
on public.post_comment_likes for select
to authenticated
using (true);

drop policy if exists "Readers like comments" on public.post_comment_likes;
create policy "Readers like comments"
on public.post_comment_likes for insert
to authenticated
with check (user_id = auth.uid());

drop policy if exists "Readers remove own comment likes" on public.post_comment_likes;
create policy "Readers remove own comment likes"
on public.post_comment_likes for delete
to authenticated
using (user_id = auth.uid());

drop policy if exists "Readers view post likes" on public.post_likes;
create policy "Readers view post likes"
on public.post_likes for select
to authenticated
using (true);

drop policy if exists "Readers like posts" on public.post_likes;
create policy "Readers like posts"
on public.post_likes for insert
to authenticated
with check (user_id = auth.uid());

drop policy if exists "Readers remove own post likes" on public.post_likes;
create policy "Readers remove own post likes"
on public.post_likes for delete
to authenticated
using (user_id = auth.uid());
