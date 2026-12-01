-- ============================================================================
-- ForgeVyn.com — Feed reactions: likes & saves
-- Run once in the Supabase SQL Editor (paste the whole file → Run).
-- Requires supabase/schema.sql to be in place. Safe to run twice.
-- ============================================================================


-- ---------------------------------------------------------------------------
-- 1. TABLES  (one row per user per game)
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


-- ---------------------------------------------------------------------------
-- 2. INDEXES
-- ---------------------------------------------------------------------------
create index if not exists game_likes_game_idx
  on public.game_likes (game_id);

create index if not exists saved_games_game_idx
  on public.saved_games (game_id);

create index if not exists saved_games_user_idx
  on public.saved_games (user_id, created_at desc);


-- ---------------------------------------------------------------------------
-- 3. AUTOMATION
-- ---------------------------------------------------------------------------

-- 3a. Keep games.likes_count / games.saves_count accurate as rows are added
--     and removed. The trigger runs as the table owner and flips the internal
--     flag so the counter guard below lets the update through.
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


-- 3b. Creators can edit their games, but likes_count and saves_count are
--     server-managed. Same bypass flag pattern as the profile tier lock.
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


-- ---------------------------------------------------------------------------
-- 4. ROW LEVEL SECURITY
-- ---------------------------------------------------------------------------
alter table public.game_likes  enable row level security;
alter table public.saved_games enable row level security;

drop policy if exists "game_likes_read_own"   on public.game_likes;
drop policy if exists "game_likes_insert_own" on public.game_likes;
drop policy if exists "game_likes_delete_own" on public.game_likes;
drop policy if exists "saved_games_read_own"   on public.saved_games;
drop policy if exists "saved_games_insert_own" on public.saved_games;
drop policy if exists "saved_games_delete_own" on public.saved_games;

-- Each user can only see their own likes/saves; counts come from games.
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


-- ---------------------------------------------------------------------------
-- 5. PERMISSIONS
-- ---------------------------------------------------------------------------
grant select, insert, delete on public.game_likes  to authenticated;
grant select, insert, delete on public.saved_games to authenticated;


-- ---------------------------------------------------------------------------
-- Done. Sanity check (optional, run on its own):
-- select tablename, policyname, cmd from pg_policies
--  where schemaname = 'public' and tablename in ('game_likes', 'saved_games');
-- ---------------------------------------------------------------------------
