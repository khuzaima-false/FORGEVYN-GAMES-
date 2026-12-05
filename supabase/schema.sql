-- ============================================================================
-- ForgeVyn.com — full database setup
-- Paste this entire file into the Supabase SQL Editor and click "Run".
-- Safe to run on a fresh project, and safe to run twice.
-- ============================================================================


-- ---------------------------------------------------------------------------
-- 1. PROFILES  (one row per auth user)
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  username    text not null,
  tier        text not null default 'free'
              check (tier in ('free', 'tier100', 'tier500', 'tier1000')),
  game_count  integer not null default 0 check (game_count >= 0),
  balance     numeric(12,2) not null default 0 check (balance >= 0),
  created_at  timestamptz not null default now(),
  constraint profiles_username_format
    check (username ~ '^[A-Za-z0-9_]{3,30}$')
);

-- usernames are unique regardless of capitalisation ("Alice" = "alice")
create unique index if not exists profiles_username_unique
  on public.profiles (lower(username));


-- ---------------------------------------------------------------------------
-- 2. GAMES
-- ---------------------------------------------------------------------------
create table if not exists public.games (
  id            uuid primary key default gen_random_uuid(),
  creator_id    uuid not null references public.profiles (id) on delete cascade,
  title         text not null
                check (char_length(trim(title)) between 1 and 120),
  description   text not null default '',
  hashtags      text[] not null default '{}',      -- e.g. '{puzzle,2d,arcade}' (no '#' symbol)
  thumbnail_url text,
  game_code     text not null default '',           -- the game's HTML/JS bundle
  asset_bytes   bigint not null default 0           -- uploaded assets (thumbnails, sprites, etc.)
                check (asset_bytes >= 0),
  aspect_ratio  text not null default '16:9'
                check (aspect_ratio in ('16:9', '9:16')),
  ad_mode       text not null default 'normal'
                check (ad_mode in ('normal', 'custom')),
  is_published  boolean not null default true,      -- true = visible to everyone, false = hidden draft
  likes_count   integer not null default 0 check (likes_count >= 0),
  saves_count   integer not null default 0 check (saves_count >= 0),
  storage_bytes bigint generated always as (
    coalesce(octet_length(game_code), 0)::bigint
    + case
        when thumbnail_url like 'data:%'
          then coalesce(octet_length(thumbnail_url), 0)::bigint
        else 0::bigint
      end
    + greatest(asset_bytes, 0)
  ) stored,
  created_at    timestamptz not null default now()
);


-- ---------------------------------------------------------------------------
-- 3. AD IMPRESSIONS  (revenue log, one row per ad view)
-- ---------------------------------------------------------------------------
create table if not exists public.ad_impressions (
  id            uuid primary key default gen_random_uuid(),
  game_id       uuid not null references public.games (id) on delete cascade,
  creator_id    uuid not null references public.profiles (id) on delete cascade,
  region_tier   text not null check (region_tier in ('Tier 1', 'Tier 3')),
  cpm_rate      numeric(10,4) not null default 0 check (cpm_rate >= 0),   -- USD per 1000 views
  creator_share numeric(12,4) not null default 0 check (creator_share >= 0), -- creator's cut in USD
  created_at    timestamptz not null default now()
);


-- ---------------------------------------------------------------------------
-- 4. PAYOUTS
-- ---------------------------------------------------------------------------
create table if not exists public.payouts (
  id         uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles (id) on delete cascade,
  amount     numeric(12,2) not null check (amount > 0),
  status     text not null default 'pending'
             check (status in ('pending', 'approved', 'paid')),
  created_at timestamptz not null default now()
);


-- ---------------------------------------------------------------------------
-- 5. INDEXES (make the app's queries fast)
-- ---------------------------------------------------------------------------
create index if not exists games_creator_idx
  on public.games (creator_id, created_at desc);

create index if not exists games_published_idx
  on public.games (created_at desc) where is_published;

create index if not exists games_hashtags_idx
  on public.games using gin (hashtags);

create index if not exists ad_impressions_creator_idx
  on public.ad_impressions (creator_id, created_at desc);

create index if not exists ad_impressions_game_idx
  on public.ad_impressions (game_id);

create index if not exists payouts_creator_idx
  on public.payouts (creator_id, created_at desc);


-- ---------------------------------------------------------------------------
-- 6. AUTOMATION
-- ---------------------------------------------------------------------------

-- 6a. When someone signs up, create their profile row automatically.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  base_username text;
begin
  base_username := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'username'), ''),
    'player_' || left(replace(new.id::text, '-', ''), 8)
  );

  -- keep only letters, numbers and underscores, and stay inside the 3-30 char rule
  base_username := regexp_replace(base_username, '[^A-Za-z0-9_]', '', 'g');
  if char_length(base_username) < 3 then
    base_username := 'player_' || left(replace(new.id::text, '-', ''), 8);
  end if;
  base_username := left(base_username, 24);

  begin
    insert into public.profiles (id, username) values (new.id, base_username);
  exception when unique_violation then
    -- username is taken: add a short piece of the user's id
    insert into public.profiles (id, username)
    values (
      new.id,
      left(base_username, 20) || '_' || left(replace(new.id::text, '-', ''), 6)
    );
  end;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();


-- 6b. Keep profiles.game_count in sync with the games table.
create or replace function public.sync_game_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform set_config('forgevyn.internal', 'on', true);

  if tg_op = 'INSERT' then
    update public.profiles
       set game_count = game_count + 1
     where id = new.creator_id;
  elsif tg_op = 'DELETE' then
    update public.profiles
       set game_count = greatest(game_count - 1, 0)
     where id = old.creator_id;
  end if;

  perform set_config('forgevyn.internal', 'off', true);
  return null;
end;
$$;

drop trigger if exists games_sync_game_count on public.games;
create trigger games_sync_game_count
  after insert or delete on public.games
  for each row execute function public.sync_game_count();


-- 6c. Users may only edit their own username. tier, balance and game_count
--     are money/admin fields and can only be changed from the dashboard,
--     the SQL editor or a service-role server action.
create or replace function public.protect_profile_fields()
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

  new.tier       := old.tier;
  new.balance    := old.balance;
  new.game_count := old.game_count;
  return new;
end;
$$;

drop trigger if exists profiles_protect_fields on public.profiles;
create trigger profiles_protect_fields
  before update on public.profiles
  for each row execute function public.protect_profile_fields();


-- ---------------------------------------------------------------------------
-- 7. ROW LEVEL SECURITY
-- ---------------------------------------------------------------------------
alter table public.profiles       enable row level security;
alter table public.games          enable row level security;
alter table public.ad_impressions enable row level security;
alter table public.payouts        enable row level security;

-- PROFILES ---------------------------------------------------------------
drop policy if exists "profiles_public_read"    on public.profiles;
drop policy if exists "profiles_insert_own"     on public.profiles;
drop policy if exists "profiles_update_own"     on public.profiles;

create policy "profiles_public_read"
  on public.profiles for select
  to anon, authenticated
  using (true);

create policy "profiles_insert_own"
  on public.profiles for insert
  to authenticated
  with check (auth.uid() = id);

create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- DEVELOPER GATE ---------------------------------------------------------
-- A developer_profiles row is the real permission layer: only developers can
-- publish games and record earnings. Also shipped as a standalone one-time
-- script: supabase/developer-gate.sql
create or replace function public.is_developer()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  return exists (
    select 1
      from public.developer_profiles
     where id = auth.uid()
  );
end;
$$;

revoke all on function public.is_developer() from public;
grant execute on function public.is_developer() to anon, authenticated;

-- GAMES ------------------------------------------------------------------
drop policy if exists "games_public_read_published" on public.games;
drop policy if exists "games_creator_read_own"      on public.games;
drop policy if exists "games_insert_own"            on public.games;
drop policy if exists "games_update_own"            on public.games;
drop policy if exists "games_delete_own"            on public.games;

-- anyone (even logged out) can view published games
create policy "games_public_read_published"
  on public.games for select
  to anon, authenticated
  using (is_published);

-- creators can also see their own unpublished drafts
create policy "games_creator_read_own"
  on public.games for select
  to authenticated
  using (auth.uid() = creator_id);

create policy "games_insert_own"
  on public.games for insert
  to authenticated
  with check (auth.uid() = creator_id and public.is_developer());

create policy "games_update_own"
  on public.games for update
  to authenticated
  using (auth.uid() = creator_id and public.is_developer())
  with check (auth.uid() = creator_id and public.is_developer());

create policy "games_delete_own"
  on public.games for delete
  to authenticated
  using (auth.uid() = creator_id and public.is_developer());

-- AD IMPRESSIONS ---------------------------------------------------------
drop policy if exists "impressions_creator_read_own"   on public.ad_impressions;
drop policy if exists "impressions_creator_insert_own" on public.ad_impressions;

-- earnings data is private: only the creator can read their own impressions
create policy "impressions_creator_read_own"
  on public.ad_impressions for select
  to authenticated
  using (creator_id = auth.uid());

create policy "impressions_creator_insert_own"
  on public.ad_impressions for insert
  to authenticated
  with check (
    creator_id = auth.uid()
    and public.is_developer()
    and exists (
      select 1 from public.games g
      where g.id = ad_impressions.game_id
        and g.creator_id = auth.uid()
    )
  );

-- PAYOUTS ----------------------------------------------------------------
drop policy if exists "payouts_creator_read_own" on public.payouts;

-- creators can see their payouts but never create or approve them;
-- you (admin) insert them from the SQL editor or with the service-role key
create policy "payouts_creator_read_own"
  on public.payouts for select
  to authenticated
  using (creator_id = auth.uid());


-- ---------------------------------------------------------------------------
-- 8. PERMISSIONS
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;

grant select          on public.profiles       to anon, authenticated;
grant insert, update  on public.profiles       to authenticated;

grant select          on public.games          to anon, authenticated;
grant insert, update, delete on public.games   to authenticated;

grant select, insert  on public.ad_impressions to authenticated;
grant select          on public.payouts        to authenticated;


-- ---------------------------------------------------------------------------
-- 9. DEVELOPER PROFILES  (creator onboarding — /developer/register)
--    Also available as a standalone one-time script:
--    supabase/developer-profiles.sql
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
                      check (storage_limit_bytes > 0),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create unique index if not exists developer_profiles_name_unique
  on public.developer_profiles (lower(developer_name));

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
    new.storage_limit_bytes := 5368709120;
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

alter table public.developer_profiles enable row level security;

drop policy if exists "developer_profiles_public_read" on public.developer_profiles;
drop policy if exists "developer_profiles_insert_own"  on public.developer_profiles;
drop policy if exists "developer_profiles_update_own"  on public.developer_profiles;

create policy "developer_profiles_public_read"
  on public.developer_profiles for select
  to anon, authenticated
  using (true);

create policy "developer_profiles_insert_own"
  on public.developer_profiles for insert
  to authenticated
  with check (auth.uid() = id);

create policy "developer_profiles_update_own"
  on public.developer_profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

grant select         on public.developer_profiles to anon, authenticated;
grant insert, update on public.developer_profiles to authenticated;


-- ---------------------------------------------------------------------------
-- 10. FEED REACTIONS  (likes & saves — Discovery Feed)
--     Also available as a standalone one-time script:
--     supabase/game-likes-saves.sql
-- ---------------------------------------------------------------------------
create table if not exists public.game_likes (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  game_id    uuid not null references public.games (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, game_id)
);

create table if not exists public.saved_games (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  game_id    uuid not null references public.games (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, game_id)
);

create index if not exists game_likes_game_idx
  on public.game_likes (game_id);

create index if not exists saved_games_game_idx
  on public.saved_games (game_id);

create index if not exists saved_games_user_idx
  on public.saved_games (user_id, created_at desc);

-- Keep games.likes_count / games.saves_count accurate automatically.
create or replace function public.sync_game_reaction_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target_game uuid;
  delta       integer;
begin
  if tg_op = 'INSERT' then
    target_game := new.game_id;
    delta := 1;
  else
    target_game := old.game_id;
    delta := -1;
  end if;

  perform set_config('forgevyn.internal', 'on', true);

  if tg_table_name = 'game_likes' then
    update public.games
       set likes_count = greatest(likes_count + delta, 0)
     where id = target_game;
  else
    update public.games
       set saves_count = greatest(saves_count + delta, 0)
     where id = target_game;
  end if;

  perform set_config('forgevyn.internal', 'off', true);
  return null;
end;
$$;

drop trigger if exists game_likes_sync_count on public.game_likes;
create trigger game_likes_sync_count
  after insert or delete on public.game_likes
  for each row execute function public.sync_game_reaction_count();

drop trigger if exists saved_games_sync_count on public.saved_games;
create trigger saved_games_sync_count
  after insert or delete on public.saved_games
  for each row execute function public.sync_game_reaction_count();

-- Creators can edit games but never fake the public reaction counters.
create or replace function public.protect_game_counters()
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
    new.likes_count := 0;
    new.saves_count := 0;
  else
    new.likes_count := old.likes_count;
    new.saves_count := old.saves_count;
  end if;

  return new;
end;
$$;

drop trigger if exists games_protect_counters on public.games;
create trigger games_protect_counters
  before insert or update on public.games
  for each row execute function public.protect_game_counters();

alter table public.game_likes  enable row level security;
alter table public.saved_games enable row level security;

drop policy if exists "game_likes_read_own"   on public.game_likes;
drop policy if exists "game_likes_insert_own" on public.game_likes;
drop policy if exists "game_likes_delete_own" on public.game_likes;
drop policy if exists "saved_games_read_own"   on public.saved_games;
drop policy if exists "saved_games_insert_own" on public.saved_games;
drop policy if exists "saved_games_delete_own" on public.saved_games;

create policy "game_likes_read_own"
  on public.game_likes for select
  to authenticated
  using (auth.uid() = user_id);

create policy "game_likes_insert_own"
  on public.game_likes for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.games g
      where g.id = game_id
        and (g.is_published or g.creator_id = auth.uid())
    )
  );

create policy "game_likes_delete_own"
  on public.game_likes for delete
  to authenticated
  using (auth.uid() = user_id);

create policy "saved_games_read_own"
  on public.saved_games for select
  to authenticated
  using (auth.uid() = user_id);

create policy "saved_games_insert_own"
  on public.saved_games for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.games g
      where g.id = game_id
        and (g.is_published or g.creator_id = auth.uid())
    )
  );

create policy "saved_games_delete_own"
  on public.saved_games for delete
  to authenticated
  using (auth.uid() = user_id);

grant select, insert, delete on public.game_likes  to authenticated;
grant select, insert, delete on public.saved_games to authenticated;


-- ---------------------------------------------------------------------------
-- 11. STORAGE QUOTA  (5 GB per developer)
--     Standalone one-time script: supabase/storage-quota.sql
-- ---------------------------------------------------------------------------

-- Existing projects created before the quota need the generated column added.
alter table public.developer_profiles
  add column if not exists storage_used_bytes bigint not null default 0
    check (storage_used_bytes >= 0),
  add column if not exists storage_limit_bytes bigint not null default 5368709120
    check (storage_limit_bytes > 0);

alter table public.games
  add column if not exists asset_bytes bigint not null default 0
  check (asset_bytes >= 0);

alter table public.games
  add column if not exists storage_bytes bigint
  generated always as (
    coalesce(octet_length(game_code), 0)::bigint
    + case
        when thumbnail_url like 'data:%'
          then coalesce(octet_length(thumbnail_url), 0)::bigint
        else 0::bigint
      end
    + greatest(asset_bytes, 0)
  ) stored;

create or replace function public.format_storage_size(p_bytes bigint)
returns text
language sql
immutable
as $$
  select case
    when p_bytes >= 1099511627776 then round(p_bytes::numeric / 1099511627776, 2)::text || ' TB'
    when p_bytes >= 1073741824    then round(p_bytes::numeric / 1073741824, 2)::text || ' GB'
    when p_bytes >= 1048576       then round(p_bytes::numeric / 1048576, 1)::text || ' MB'
    when p_bytes >= 1024          then round(p_bytes::numeric / 1024, 1)::text || ' KB'
    else p_bytes::text || ' bytes'
  end;
$$;

select set_config('forgevyn.internal', 'on', true);

update public.developer_profiles
   set storage_limit_bytes = 5368709120
 where storage_limit_bytes < 5368709120;

update public.developer_profiles
   set storage_used_bytes = 0;

update public.developer_profiles dp
   set storage_used_bytes = coalesce((
     select sum(g.storage_bytes)::bigint
     from public.games g
     where g.creator_id = dp.id
   ), 0);

select set_config('forgevyn.internal', 'off', true);

create or replace function public.enforce_game_storage_quota()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target_id   uuid;
  old_bytes   bigint := 0;
  new_bytes   bigint := 0;
  delta       bigint := 0;
  used_bytes  bigint;
  limit_bytes bigint;
  remaining   bigint;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    old_bytes := coalesce(old.storage_bytes, 0);
  end if;

  if tg_op in ('INSERT', 'UPDATE') then
    new_bytes := coalesce(new.storage_bytes, 0);
  end if;

  if tg_op = 'INSERT' then
    target_id := new.creator_id;
    delta := new_bytes;
  elsif tg_op = 'DELETE' then
    target_id := old.creator_id;
    delta := -old_bytes;
  elsif new.creator_id is distinct from old.creator_id then
    perform set_config('forgevyn.internal', 'on', true);
    update public.developer_profiles
       set storage_used_bytes = greatest(storage_used_bytes - old_bytes, 0)
     where id = old.creator_id;
    perform set_config('forgevyn.internal', 'off', true);

    target_id := new.creator_id;
    delta := new_bytes;
  else
    target_id := new.creator_id;
    delta := new_bytes - old_bytes;
  end if;

  select storage_used_bytes, storage_limit_bytes
    into used_bytes, limit_bytes
    from public.developer_profiles
   where id = target_id
   for update;

  if not found then
    raise exception 'Create your developer profile before publishing games.';
  end if;

  if used_bytes + delta > limit_bytes then
    remaining := greatest(limit_bytes - used_bytes, 0);
    raise exception 'Storage limit exceeded. You have % of % remaining.',
      public.format_storage_size(remaining),
      public.format_storage_size(limit_bytes)
      using errcode = '54000';
  end if;

  if delta <> 0 then
    perform set_config('forgevyn.internal', 'on', true);
    update public.developer_profiles
       set storage_used_bytes = greatest(used_bytes + delta, 0)
     where id = target_id;
    perform set_config('forgevyn.internal', 'off', true);
  end if;

  return null;
end;
$$;

drop trigger if exists games_storage_quota on public.games;
create trigger games_storage_quota
  after insert or delete or update of game_code, thumbnail_url, asset_bytes, creator_id
  on public.games
  for each row execute function public.enforce_game_storage_quota();


-- ---------------------------------------------------------------------------
-- 12. GAME CRASH LOGS + GAME REPORTS
--     Standalone one-time script: supabase/game-reports-crash-logs.sql
-- ---------------------------------------------------------------------------
create table if not exists public.game_crash_logs (
  id            uuid primary key default gen_random_uuid(),
  game_id       uuid not null references public.games (id) on delete cascade,
  user_id       uuid references public.profiles (id) on delete set null,
  error_message text not null
                check (char_length(error_message) between 1 and 2000),
  stack_trace   text
                check (stack_trace is null or char_length(stack_trace) <= 8000),
  created_at    timestamptz not null default now()
);

create index if not exists game_crash_logs_game_idx
  on public.game_crash_logs (game_id, created_at desc);

alter table public.game_crash_logs enable row level security;

revoke all on public.game_crash_logs from anon, authenticated;
grant insert on public.game_crash_logs to anon, authenticated;

drop policy if exists "game_crash_logs_insert_any" on public.game_crash_logs;
create policy "game_crash_logs_insert_any"
  on public.game_crash_logs for insert
  to anon, authenticated
  with check (user_id is null or user_id = auth.uid());

create table if not exists public.game_reports (
  id          uuid primary key default gen_random_uuid(),
  game_id     uuid not null references public.games (id) on delete cascade,
  reporter_id uuid references public.profiles (id) on delete set null,
  reason      text not null
              check (reason in ('broken', 'inappropriate', 'spam', 'other')),
  details     text not null default ''
              check (char_length(details) <= 1000),
  status      text not null default 'open'
              check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  created_at  timestamptz not null default now()
);

create index if not exists game_reports_status_idx
  on public.game_reports (status, created_at desc);

create index if not exists game_reports_game_idx
  on public.game_reports (game_id, created_at desc);

alter table public.game_reports enable row level security;

revoke all on public.game_reports from anon, authenticated;
grant select, insert on public.game_reports to authenticated;

drop policy if exists "game_reports_insert_own" on public.game_reports;
create policy "game_reports_insert_own"
  on public.game_reports for insert
  to authenticated
  with check (reporter_id = auth.uid() and status = 'open');

drop policy if exists "game_reports_read_own" on public.game_reports;
create policy "game_reports_read_own"
  on public.game_reports for select
  to authenticated
  using (reporter_id = auth.uid());


-- ---------------------------------------------------------------------------
-- 13. MODERATION  (reports inbox, game bans, developer email warnings)
--     Standalone one-time script: supabase/moderation.sql
-- ---------------------------------------------------------------------------
create table if not exists public.moderators (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.moderators enable row level security;
revoke all on public.moderators from anon, authenticated;

create or replace function public.is_moderator()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.moderators
     where user_id = auth.uid()
  );
$$;

revoke all on function public.is_moderator() from public;
grant execute on function public.is_moderator() to anon, authenticated;

alter table public.games
  add column if not exists is_banned boolean not null default false;

alter table public.games
  add column if not exists banned_at timestamptz;

alter table public.games
  add column if not exists banned_reason text not null default '';

do $$
begin
  if not exists (
    select 1
      from pg_constraint
     where conname = 'games_banned_reason_length'
       and conrelid = 'public.games'::regclass
  ) then
    alter table public.games
      add constraint games_banned_reason_length
      check (char_length(banned_reason) <= 1000);
  end if;
end;
$$;

create index if not exists games_banned_idx
  on public.games (created_at desc) where is_banned;

create index if not exists games_feed_active_idx
  on public.games (created_at desc) where is_published and not is_banned;

-- Moderators can see every game, including drafts and banned games.
drop policy if exists "games_read_moderator" on public.games;
create policy "games_read_moderator"
  on public.games for select
  to authenticated
  using (public.is_moderator());

-- Banned games disappear from the public feed. Their creator can still see
-- them, and moderators can still review/restore them.
drop policy if exists "games_hide_banned" on public.games;
create policy "games_hide_banned"
  on public.games
  as restrictive
  for select
  to anon, authenticated
  using (
    not is_banned
    or creator_id = auth.uid()
    or public.is_moderator()
  );

-- Moderators can ban or restore any game.
drop policy if exists "games_update_moderator" on public.games;
create policy "games_update_moderator"
  on public.games for update
  to authenticated
  using (public.is_moderator())
  with check (public.is_moderator());

-- Moderators can read every report and move it through the workflow.
grant update on public.game_reports to authenticated;

drop policy if exists "game_reports_read_moderator" on public.game_reports;
create policy "game_reports_read_moderator"
  on public.game_reports for select
  to authenticated
  using (public.is_moderator());

drop policy if exists "game_reports_update_moderator" on public.game_reports;
create policy "game_reports_update_moderator"
  on public.game_reports for update
  to authenticated
  using (public.is_moderator())
  with check (public.is_moderator());

create table if not exists public.moderation_actions (
  id            uuid primary key default gen_random_uuid(),
  moderator_id  uuid references public.profiles (id) on delete set null,
  game_id       uuid references public.games (id) on delete set null,
  report_id     uuid references public.game_reports (id) on delete set null,
  action        text not null
                check (action in (
                  'ban', 'unban', 'warn',
                  'reviewing', 'resolved', 'dismissed'
                )),
  note          text not null default ''
                check (char_length(note) <= 4000),
  email_sent    boolean not null default false,
  created_at    timestamptz not null default now()
);

create index if not exists moderation_actions_created_idx
  on public.moderation_actions (created_at desc);

create index if not exists moderation_actions_game_idx
  on public.moderation_actions (game_id, created_at desc);

alter table public.moderation_actions enable row level security;

revoke all on public.moderation_actions from anon, authenticated;
grant select, insert on public.moderation_actions to authenticated;

drop policy if exists "moderation_actions_read_moderator" on public.moderation_actions;
create policy "moderation_actions_read_moderator"
  on public.moderation_actions for select
  to authenticated
  using (public.is_moderator());

drop policy if exists "moderation_actions_insert_moderator" on public.moderation_actions;
create policy "moderation_actions_insert_moderator"
  on public.moderation_actions for insert
  to authenticated
  with check (public.is_moderator() and moderator_id = auth.uid());

create or replace function public.get_moderator_target_email(target_user_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  result text;
begin
  if not public.is_moderator() then
    raise exception 'Moderator access required.' using errcode = '42501';
  end if;

  select email into result
    from auth.users
   where id = target_user_id;

  return result;
end;
$$;

revoke all on function public.get_moderator_target_email(uuid) from public;
grant execute on function public.get_moderator_target_email(uuid) to authenticated;

insert into public.moderators (user_id)
select id
  from public.profiles
 where lower(username) = lower('khuzaima_the_builder')
on conflict (user_id) do nothing;


-- ---------------------------------------------------------------------------
-- 14. REMOTE MCP  (external AI clients — deploy/update 9:16 games)
--     Also available as a standalone one-time script: supabase/mcp.sql
-- ---------------------------------------------------------------------------

alter table public.games
  add column if not exists bundle_path text not null default '',
  add column if not exists version integer not null default 1,
  add column if not exists updated_at timestamptz not null default now();

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'games_version_positive'
       and conrelid = 'public.games'::regclass
  ) then
    alter table public.games
      add constraint games_version_positive check (version > 0);
  end if;
end;
$$;

update public.games
   set aspect_ratio = '9:16'
 where aspect_ratio is distinct from '9:16';

alter table public.games alter column aspect_ratio set default '9:16';

do $$
begin
  if exists (
    select 1 from pg_constraint
     where conname = 'games_aspect_ratio_check'
       and conrelid = 'public.games'::regclass
  ) then
    alter table public.games drop constraint games_aspect_ratio_check;
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'games_aspect_ratio_vertical'
       and conrelid = 'public.games'::regclass
  ) then
    alter table public.games
      add constraint games_aspect_ratio_vertical check (aspect_ratio = '9:16');
  end if;
end;
$$;

create or replace function public.touch_game()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists games_touch on public.games;
create trigger games_touch
  before update on public.games
  for each row execute function public.touch_game();

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'developer_profiles_storage_within_limit'
       and conrelid = 'public.developer_profiles'::regclass
  ) then
    alter table public.developer_profiles
      add constraint developer_profiles_storage_within_limit
      check (storage_used_bytes <= storage_limit_bytes);
  end if;
end;
$$;

insert into storage.buckets (id, name, public)
values ('game-bundles', 'game-bundles', false)
on conflict (id) do nothing;

create table if not exists public.mcp_tokens (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.developer_profiles (id) on delete cascade,
  token_hash   text not null unique,
  label        text not null
               check (char_length(trim(label)) between 1 and 80),
  created_at   timestamptz not null default now(),
  last_used_at timestamptz
);

create index if not exists mcp_tokens_user_idx
  on public.mcp_tokens (user_id, created_at desc);

alter table public.mcp_tokens enable row level security;

revoke all on public.mcp_tokens from anon, authenticated;
grant select, insert, delete on public.mcp_tokens to authenticated;

drop policy if exists "mcp_tokens_select_own" on public.mcp_tokens;
create policy "mcp_tokens_select_own"
  on public.mcp_tokens for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "mcp_tokens_insert_own" on public.mcp_tokens;
create policy "mcp_tokens_insert_own"
  on public.mcp_tokens for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "mcp_tokens_delete_own" on public.mcp_tokens;
create policy "mcp_tokens_delete_own"
  on public.mcp_tokens for delete
  to authenticated
  using (user_id = auth.uid());

create or replace function public.mcp_authenticate(p_token_hash text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  result jsonb;
begin
  if p_token_hash is null or char_length(p_token_hash) <> 64 then
    return null;
  end if;

  select jsonb_build_object(
    'userId', t.user_id,
    'developerName', dp.developer_name,
    'teamName', dp.team_name,
    'storageUsedBytes', dp.storage_used_bytes,
    'storageLimitBytes', dp.storage_limit_bytes,
    'remainingBytes', greatest(dp.storage_limit_bytes - dp.storage_used_bytes, 0)
  )
    into result
    from public.mcp_tokens t
    join public.developer_profiles dp on dp.id = t.user_id
   where t.token_hash = lower(p_token_hash);

  if result is null then
    return null;
  end if;

  update public.mcp_tokens
     set last_used_at = now()
   where token_hash = lower(p_token_hash);

  return result;
end;
$$;

revoke all on function public.mcp_authenticate(text) from public;
grant execute on function public.mcp_authenticate(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 15. OAUTH 2.1 for Gemini / Connected Apps
--     Also available as a standalone one-time script:
--     supabase/mcp-oauth.sql
-- ---------------------------------------------------------------------------

create table if not exists public.mcp_oauth_clients (
  client_id                  text primary key,
  client_name                text not null default '',
  redirect_uris              text[] not null,
  token_endpoint_auth_method text not null default 'none',
  client_secret_hash         text,
  created_at                 timestamptz not null default now()
);

create table if not exists public.mcp_oauth_codes (
  code_hash      text primary key,
  client_id      text not null references public.mcp_oauth_clients (client_id) on delete cascade,
  user_id        uuid not null references public.developer_profiles (id) on delete cascade,
  redirect_uri   text not null,
  code_challenge text not null,
  resource       text not null,
  scope          text not null default '',
  expires_at     timestamptz not null default (now() + interval '5 minutes'),
  used_at        timestamptz
);

create table if not exists public.mcp_oauth_tokens (
  access_token_hash  text primary key,
  refresh_token_hash text unique,
  user_id            uuid not null references public.developer_profiles (id) on delete cascade,
  client_id          text not null references public.mcp_oauth_clients (client_id) on delete cascade,
  resource           text not null,
  scope              text not null default '',
  expires_at         timestamptz not null,
  created_at         timestamptz not null default now(),
  revoked_at         timestamptz
);

create index if not exists mcp_oauth_codes_expires_idx
  on public.mcp_oauth_codes (expires_at);

create index if not exists mcp_oauth_tokens_user_idx
  on public.mcp_oauth_tokens (user_id, created_at desc);

alter table public.mcp_oauth_clients enable row level security;
alter table public.mcp_oauth_codes enable row level security;
alter table public.mcp_oauth_tokens enable row level security;

revoke all on public.mcp_oauth_clients from anon, authenticated;
revoke all on public.mcp_oauth_codes from anon, authenticated;
revoke all on public.mcp_oauth_tokens from anon, authenticated;

create or replace function public.mcp_oauth_redirect_matches(
  p_allowed text[],
  p_redirect text
)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from unnest(coalesce(p_allowed, '{}'::text[])) as allowed
     where p_redirect = allowed
        or (allowed like '%*' and p_redirect like replace(allowed, '*', '%'))
  );
$$;

revoke all on function public.mcp_oauth_redirect_matches(text[], text) from public;
grant execute on function public.mcp_oauth_redirect_matches(text[], text) to anon, authenticated;

create or replace function public.mcp_oauth_validate_resource(p_resource text)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select p_resource in (
    'https://forgevyn.com/api/mcp',
    'https://forgevyn.com/api/mcp/',
    'http://localhost:3000/api/mcp',
    'http://127.0.0.1:3000/api/mcp'
  );
$$;

revoke all on function public.mcp_oauth_validate_resource(text) from public;
grant execute on function public.mcp_oauth_validate_resource(text) to anon, authenticated;

create or replace function public.mcp_oauth_new_secret()
returns text
language sql
volatile
set search_path = public, pg_temp
as $$
  select replace(gen_random_uuid()::text, '-', '')
      || replace(gen_random_uuid()::text, '-', '');
$$;

revoke all on function public.mcp_oauth_new_secret() from public;

create or replace function public.mcp_oauth_register_client(
  p_redirect_uris text[],
  p_client_name text default '',
  p_token_endpoint_auth_method text default 'none'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_client_id     text;
  v_client_secret text;
  v_uri           text;
begin
  if coalesce(array_length(p_redirect_uris, 1), 0) = 0 then
    raise exception 'At least one redirect_uri is required.' using errcode = '22023';
  end if;

  if array_length(p_redirect_uris, 1) > 10 then
    raise exception 'Too many redirect URIs (maximum 10).' using errcode = '22023';
  end if;

  foreach v_uri in array p_redirect_uris loop
    if v_uri is null
       or char_length(v_uri) > 2000
       or (v_uri not like 'https://%' and v_uri not like 'http://localhost:%' and v_uri not like 'http://127.0.0.1:%') then
      raise exception 'Invalid redirect URI: %. Use HTTPS or localhost.', coalesce(v_uri, 'null') using errcode = '22023';
    end if;
  end loop;

  v_client_id := 'fv_oauth_' || public.mcp_oauth_new_secret();
  v_client_secret := public.mcp_oauth_new_secret();

  insert into public.mcp_oauth_clients (
    client_id,
    client_name,
    redirect_uris,
    token_endpoint_auth_method,
    client_secret_hash
  ) values (
    v_client_id,
    left(coalesce(nullif(trim(p_client_name), ''), 'MCP client'), 120),
    p_redirect_uris,
    case
      when p_token_endpoint_auth_method in ('none', 'client_secret_post', 'client_secret_basic')
        then p_token_endpoint_auth_method
      else 'none'
    end,
    encode(sha256(convert_to(v_client_secret, 'UTF8')), 'hex')
  );

  return jsonb_build_object(
    'client_id', v_client_id,
    'client_secret', v_client_secret,
    'client_name', left(coalesce(nullif(trim(p_client_name), ''), 'MCP client'), 120),
    'redirect_uris', to_jsonb(p_redirect_uris),
    'token_endpoint_auth_method', p_token_endpoint_auth_method,
    'grant_types', to_jsonb(array['authorization_code', 'refresh_token']),
    'response_types', to_jsonb(array['code'])
  );
end;
$$;

revoke all on function public.mcp_oauth_register_client(text[], text, text) from public;
grant execute on function public.mcp_oauth_register_client(text[], text, text) to anon, authenticated;

create or replace function public.mcp_oauth_create_code(
  p_client_id text,
  p_redirect_uri text,
  p_code_challenge text,
  p_resource text,
  p_scope text default ''
)
returns text
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_client  public.mcp_oauth_clients%rowtype;
  v_code    text;
  v_scope   text;
begin
  if v_user_id is null then
    raise exception 'Sign in to ForgeVyn first.' using errcode = '42501';
  end if;

  if not public.mcp_oauth_validate_resource(p_resource) then
    raise exception 'Invalid OAuth resource.' using errcode = '22023';
  end if;

  if char_length(coalesce(p_code_challenge, '')) < 40
     or char_length(p_code_challenge) > 128 then
    raise exception 'Invalid PKCE code challenge.' using errcode = '22023';
  end if;

  select * into v_client
    from public.mcp_oauth_clients
   where client_id = p_client_id;

  if not found then
    raise exception 'Unknown OAuth client.' using errcode = '22023';
  end if;

  if not public.mcp_oauth_redirect_matches(v_client.redirect_uris, p_redirect_uri) then
    raise exception 'redirect_uri is not registered for this client.' using errcode = '22023';
  end if;

  if not exists (select 1 from public.developer_profiles where id = v_user_id) then
    raise exception 'A developer account is required.' using errcode = '42501';
  end if;

  v_code := public.mcp_oauth_new_secret();

  if nullif(trim(coalesce(p_scope, '')), '') is not null then
    v_scope := left(trim(p_scope), 200);
  else
    v_scope := 'mcp.read mcp.deploy';
  end if;

  insert into public.mcp_oauth_codes (
    code_hash,
    client_id,
    user_id,
    redirect_uri,
    code_challenge,
    resource,
    scope
  ) values (
    encode(sha256(convert_to(v_code, 'UTF8')), 'hex'),
    p_client_id,
    v_user_id,
    p_redirect_uri,
    p_code_challenge,
    p_resource,
    v_scope
  );

  return v_code;
end;
$$;

revoke all on function public.mcp_oauth_create_code(text, text, text, text, text) from public;
grant execute on function public.mcp_oauth_create_code(text, text, text, text, text) to authenticated;

create or replace function public.mcp_oauth_exchange_code(
  p_code_hash text,
  p_client_id text,
  p_redirect_uri text,
  p_resource text,
  p_code_challenge text,
  p_client_secret text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_client  public.mcp_oauth_clients%rowtype;
  v_code    public.mcp_oauth_codes%rowtype;
  v_access  text;
  v_refresh text;
begin
  select * into v_client
    from public.mcp_oauth_clients
   where client_id = p_client_id;

  if not found then
    return null;
  end if;

  if v_client.token_endpoint_auth_method <> 'none' then
    if p_client_secret is null
       or encode(sha256(convert_to(p_client_secret, 'UTF8')), 'hex') is distinct from v_client.client_secret_hash then
      return null;
    end if;
  end if;

  update public.mcp_oauth_codes
     set used_at = now()
   where code_hash = p_code_hash
     and client_id = p_client_id
     and redirect_uri = p_redirect_uri
     and resource = p_resource
     and code_challenge = p_code_challenge
     and used_at is null
     and expires_at > now()
  returning * into v_code;

  if not found then
    return null;
  end if;

  v_access := public.mcp_oauth_new_secret();
  v_refresh := public.mcp_oauth_new_secret();

  insert into public.mcp_oauth_tokens (
    access_token_hash,
    refresh_token_hash,
    user_id,
    client_id,
    resource,
    scope,
    expires_at
  ) values (
    encode(sha256(convert_to(v_access, 'UTF8')), 'hex'),
    encode(sha256(convert_to(v_refresh, 'UTF8')), 'hex'),
    v_code.user_id,
    p_client_id,
    p_resource,
    v_code.scope,
    now() + interval '7 days'
  );

  return jsonb_build_object(
    'access_token', v_access,
    'refresh_token', v_refresh,
    'token_type', 'Bearer',
    'expires_in', 604800,
    'scope', v_code.scope,
    'resource', p_resource
  );
end;
$$;

revoke all on function public.mcp_oauth_exchange_code(text, text, text, text, text, text) from public;
grant execute on function public.mcp_oauth_exchange_code(text, text, text, text, text, text) to anon, authenticated;

create or replace function public.mcp_oauth_authenticate(
  p_token_hash text,
  p_resource text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  result jsonb;
begin
  if not public.mcp_oauth_validate_resource(p_resource) then
    return null;
  end if;

  select jsonb_build_object(
    'userId', t.user_id,
    'developerName', dp.developer_name,
    'teamName', dp.team_name,
    'storageUsedBytes', dp.storage_used_bytes,
    'storageLimitBytes', dp.storage_limit_bytes,
    'remainingBytes', greatest(dp.storage_limit_bytes - dp.storage_used_bytes, 0),
    'scope', t.scope
  )
    into result
    from public.mcp_oauth_tokens t
    join public.developer_profiles dp on dp.id = t.user_id
   where t.access_token_hash = p_token_hash
     and t.resource = p_resource
     and t.revoked_at is null
     and t.expires_at > now();

  return result;
end;
$$;

revoke all on function public.mcp_oauth_authenticate(text, text) from public;
grant execute on function public.mcp_oauth_authenticate(text, text) to anon, authenticated;

create or replace function public.mcp_oauth_refresh(
  p_refresh_token_hash text,
  p_client_id text,
  p_resource text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_token  public.mcp_oauth_tokens%rowtype;
  v_access text;
begin
  if not public.mcp_oauth_validate_resource(p_resource) then
    return null;
  end if;

  select * into v_token
    from public.mcp_oauth_tokens
   where refresh_token_hash = p_refresh_token_hash
     and client_id = p_client_id
     and resource = p_resource
     and revoked_at is null
   for update;

  if not found then
    return null;
  end if;

  v_access := public.mcp_oauth_new_secret();

  update public.mcp_oauth_tokens
     set access_token_hash = encode(sha256(convert_to(v_access, 'UTF8')), 'hex'),
         expires_at = now() + interval '7 days'
   where refresh_token_hash = p_refresh_token_hash;

  return jsonb_build_object(
    'access_token', v_access,
    'refresh_token', null,
    'token_type', 'Bearer',
    'expires_in', 604800,
    'scope', v_token.scope,
    'resource', p_resource
  );
end;
$$;

revoke all on function public.mcp_oauth_refresh(text, text, text) from public;
grant execute on function public.mcp_oauth_refresh(text, text, text) to anon, authenticated;

create or replace function public.mcp_oauth_revoke(p_token_hash text)
returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
begin
  update public.mcp_oauth_tokens
     set revoked_at = now()
   where access_token_hash = p_token_hash
      or refresh_token_hash = p_token_hash;
end;
$$;

revoke all on function public.mcp_oauth_revoke(text) from public;
grant execute on function public.mcp_oauth_revoke(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Done. Sanity check (optional, run on its own):
-- select tablename, policyname, cmd from pg_policies
--  where schemaname = 'public' order by tablename, policyname;
-- ---------------------------------------------------------------------------
