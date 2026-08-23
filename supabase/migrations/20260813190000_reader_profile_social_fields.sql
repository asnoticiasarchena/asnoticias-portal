alter table public.reader_profiles
  add column if not exists phone_country_iso text,
  add column if not exists website_url text,
  add column if not exists linkedin_url text,
  add column if not exists instagram_url text,
  add column if not exists x_url text,
  add column if not exists youtube_url text;
