alter table public.editorial_profiles
  add column if not exists two_factor_enabled boolean not null default false,
  add column if not exists two_factor_enabled_at timestamptz;

alter table public.reader_profiles
  add column if not exists two_factor_enabled boolean not null default false,
  add column if not exists two_factor_enabled_at timestamptz;

update public.editorial_profiles
set
  two_factor_enabled = false,
  two_factor_enabled_at = null
where two_factor_enabled_at is null;

update public.reader_profiles
set
  two_factor_enabled = false,
  two_factor_enabled_at = null
where two_factor_enabled_at is null;
