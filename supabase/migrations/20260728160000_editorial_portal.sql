create extension if not exists pgcrypto;

do $$ begin
  create type public.post_category as enum ('mercados', 'economia', 'empresas', 'geopolitica', 'opiniao', 'agro');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.post_status as enum ('draft', 'published', 'archived');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.post_source_kind as enum ('manual', 'automation', 'import');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.editorial_role as enum ('editor', 'admin');
exception when duplicate_object then null;
end $$;

create table if not exists public.editorial_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  display_name text not null,
  role public.editorial_role not null default 'editor',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  legacy_id text unique,
  slug text not null unique,
  title text not null check (char_length(title) between 8 and 180),
  subtitle text,
  summary text not null check (char_length(summary) between 20 and 600),
  content jsonb not null default '[]'::jsonb,
  category public.post_category not null default 'mercados',
  tags text[] not null default '{}',
  image_url text not null,
  image_alt text,
  image_caption text,
  author_name text not null default 'Redacción',
  author_id uuid references auth.users(id) on delete set null,
  source_kind public.post_source_kind not null default 'manual',
  status public.post_status not null default 'draft',
  is_breaking boolean not null default false,
  is_featured boolean not null default true,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  editorial_meta jsonb not null default '{}'::jsonb,
  view_count integer not null default 0,
  constraint posts_content_array check (jsonb_typeof(content) = 'array')
);

create index if not exists posts_public_idx
  on public.posts (status, deleted_at, published_at desc);

create index if not exists posts_category_idx
  on public.posts (category, published_at desc)
  where deleted_at is null;

create index if not exists posts_tags_idx
  on public.posts using gin (tags);

create table if not exists public.newsletter_subscribers (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  status text not null default 'active' check (status in ('active', 'unsubscribed', 'bounced')),
  source text not null default 'site',
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  unsubscribed_at timestamptz,
  last_notified_at timestamptz
);

create table if not exists public.editorial_login_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.post_notifications (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  subscriber_id uuid not null references public.newsletter_subscribers(id) on delete cascade,
  sent_at timestamptz not null default now(),
  provider_id text,
  unique (post_id, subscriber_id)
);

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists editorial_profiles_touch_updated_at on public.editorial_profiles;
create trigger editorial_profiles_touch_updated_at
before update on public.editorial_profiles
for each row execute function public.touch_updated_at();

drop trigger if exists posts_touch_updated_at on public.posts;
create trigger posts_touch_updated_at
before update on public.posts
for each row execute function public.touch_updated_at();

create or replace function public.current_user_is_editor()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.editorial_profiles profile
    where profile.id = auth.uid()
      and profile.active = true
  );
$$;

alter table public.editorial_profiles enable row level security;
alter table public.posts enable row level security;
alter table public.newsletter_subscribers enable row level security;
alter table public.editorial_login_codes enable row level security;
alter table public.post_notifications enable row level security;

drop policy if exists "Editors read own profile" on public.editorial_profiles;
create policy "Editors read own profile"
on public.editorial_profiles
for select
to authenticated
using (id = auth.uid());

drop policy if exists "Public reads published posts" on public.posts;
create policy "Public reads published posts"
on public.posts
for select
to anon, authenticated
using (status = 'published' and deleted_at is null);

drop policy if exists "Editors read all posts" on public.posts;
create policy "Editors read all posts"
on public.posts
for select
to authenticated
using (public.current_user_is_editor());

drop policy if exists "Editors insert posts" on public.posts;
create policy "Editors insert posts"
on public.posts
for insert
to authenticated
with check (public.current_user_is_editor());

drop policy if exists "Editors update posts" on public.posts;
create policy "Editors update posts"
on public.posts
for update
to authenticated
using (public.current_user_is_editor())
with check (public.current_user_is_editor());

drop policy if exists "Editors delete posts" on public.posts;
create policy "Editors delete posts"
on public.posts
for delete
to authenticated
using (public.current_user_is_editor());

drop policy if exists "Newsletter public subscribe" on public.newsletter_subscribers;
create policy "Newsletter public subscribe"
on public.newsletter_subscribers
for insert
to anon, authenticated
with check (
  status = 'active'
  and email ~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$'
);

drop policy if exists "Editors read subscribers" on public.newsletter_subscribers;
create policy "Editors read subscribers"
on public.newsletter_subscribers
for select
to authenticated
using (public.current_user_is_editor());

drop policy if exists "Editors manage subscribers" on public.newsletter_subscribers;
create policy "Editors manage subscribers"
on public.newsletter_subscribers
for update
to authenticated
using (public.current_user_is_editor())
with check (public.current_user_is_editor());

drop policy if exists "Editors manage login codes" on public.editorial_login_codes;
create policy "Editors manage login codes"
on public.editorial_login_codes
for all
to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

drop policy if exists "Editors read notifications" on public.post_notifications;
create policy "Editors read notifications"
on public.post_notifications
for select
to authenticated
using (public.current_user_is_editor());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'post-images',
  'post-images',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public reads post images" on storage.objects;
create policy "Public reads post images"
on storage.objects
for select
to anon, authenticated
using (bucket_id = 'post-images');

drop policy if exists "Editors upload post images" on storage.objects;
create policy "Editors upload post images"
on storage.objects
for insert
to authenticated
with check (bucket_id = 'post-images' and public.current_user_is_editor());

drop policy if exists "Editors update post images" on storage.objects;
create policy "Editors update post images"
on storage.objects
for update
to authenticated
using (bucket_id = 'post-images' and public.current_user_is_editor())
with check (bucket_id = 'post-images' and public.current_user_is_editor());

drop policy if exists "Editors delete post images" on storage.objects;
create policy "Editors delete post images"
on storage.objects
for delete
to authenticated
using (bucket_id = 'post-images' and public.current_user_is_editor());
