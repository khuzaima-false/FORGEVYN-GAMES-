-- ============================================================================
-- ForgeVyn.com — Developer Accounts (creator onboarding)
-- Run this ONCE in the Supabase SQL Editor (paste the whole file → Run).
-- Safe to run on an existing project: it only adds the developer_profiles
-- table and its security rules. Requires supabase/schema.sql to be in place.
-- After running this, run supabase/storage-quota.sql to enable the
-- 5 GB quota tracking and enforcement on the games table.
-- ============================================================================


-- ---------------------------------------------------------------------------
-- 1. DEVELOPER PROFILES  (one row per developer/creator)
-- ---------------------------------------------------------------------------
create table if not exists public.developer_profiles (
  id                  uuid primary key references public.profiles (id) on delete cascade,
  developer_name      text not null
                      check (char_length(trim(developer_name)) between 2 and 60),
  team_name           text not null
                      check (char_length(trim(team_name)) between 2 and 60),
  bio                 text not null default ''
                      check (char_length(bio) <= 160),
  storage_used_bytes  bigint not null default 0
                      check (storage_used_bytes >= 0),
  storage_limit_bytes bigint not null default 5368709120
                      check (storage_limit_bytes > 0),  -- 5 GiB free quota
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- Developer names work like public handles: unique, ignoring capitalisation.
create unique index if not exists developer_profiles_name_unique
  on public.developer_profiles (lower(developer_name));


-- ---------------------------------------------------------------------------
-- 2. AUTOMATION
-- ---------------------------------------------------------------------------

-- 2a. Keep updated_at fresh.
create or replace function public.touch_developer_profile()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists developer_profiles_touch on public.developer_profiles;
create trigger developer_profiles_touch
  before update on public.developer_profiles
  for each row execute function public.touch_developer_profile();


-- 2b. Storage quota is server-managed. Clients can never raise their own
--     limit, fake usage, or touch timestamps. Same bypass flag pattern as the
--     profile tier lock in schema.sql (forgevyn.internal = 'on').
create or replace function public.protect_developer_storage()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(current_setting('forgevyn.internal', true), '') = 'on'
     or coalesce(current_setting('request.jwt.claim.role', true), '')
        not in ('anon', 'authenticated') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.storage_used_bytes  := 0;
    new.storage_limit_bytes := 5368709120;  -- 5 GiB
  else
    new.storage_used_bytes  := old.storage_used_bytes;
    new.storage_limit_bytes := old.storage_limit_bytes;
    new.created_at          := old.created_at;
  end if;

  return new;
end;
$$;

drop trigger if exists developer_profiles_protect on public.developer_profiles;
create trigger developer_profiles_protect
  before insert or update on public.developer_profiles
  for each row execute function public.protect_developer_storage();


-- ---------------------------------------------------------------------------
-- 3. ROW LEVEL SECURITY
-- ---------------------------------------------------------------------------
alter table public.developer_profiles enable row level security;

drop policy if exists "developer_profiles_public_read" on public.developer_profiles;
drop policy if exists "developer_profiles_insert_own"  on public.developer_profiles;
drop policy if exists "developer_profiles_update_own"  on public.developer_profiles;

-- Public info: game cards and creator pages show the developer/team name.
create policy "developer_profiles_public_read"
  on public.developer_profiles for select
  to anon, authenticated
  using (true);

-- A developer row always belongs to the signed-in user (auth.uid()).
create policy "developer_profiles_insert_own"
  on public.developer_profiles for insert
  to authenticated
  with check (auth.uid() = id);

create policy "developer_profiles_update_own"
  on public.developer_profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);


-- ---------------------------------------------------------------------------
-- 4. PERMISSIONS
-- ---------------------------------------------------------------------------
grant select         on public.developer_profiles to anon, authenticated;
grant insert, update on public.developer_profiles to authenticated;


-- ---------------------------------------------------------------------------
-- Done. Sanity check (optional, run on its own):
-- select * from public.developer_profiles;
-- ---------------------------------------------------------------------------
