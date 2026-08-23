alter table public.reader_profiles
  add column if not exists first_name text,
  add column if not exists last_name text,
  add column if not exists phone_country_code text,
  add column if not exists phone_country_name text,
  add column if not exists phone_area_code text,
  add column if not exists phone_number text;
