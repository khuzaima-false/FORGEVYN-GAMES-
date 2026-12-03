-- ============================================================================
-- ForgeVyn — repair likes & saves tables
-- Run once in Supabase → SQL Editor. Safe to run twice.
--
-- Why: the live game_likes / saved_games tables came from an older schema
-- (they have an extra "id" column and incomplete RLS/grants). Likes happened
-- to work, saves were rejected. This rebuilds both tables in the exact shape
-- the app expects, keeps existing rows, fixes privileges and enables RLS.
-- ============================================================================

begin;

-- 1. Build the correct tables under temporary names.
create table if not exists public.game_likes_new (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  game_id    uuid not null references public.games (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, game_id)
);

create table if not exists public.saved_games_new (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  game_id    uuid not null references public.games (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, game_id)
);

-- 2. Copy existing rows across (skips orphans/duplicates).
insert into public.game_likes_new (user_id, game_id, created_at)
select l.user_id, l.game_id, coalesce(l.created_at, now())
from public.game_likes l
join public.profiles p on p.id = l.user_id
join public.games g on g.id = l.game_id
on conflict (user_id, game_id) do nothing;

insert into public.saved_games_new (user_id, game_id, created_at)
select s.user_id, s.game_id, coalesce(s.created_at, now())
from public.saved_games s
join public.profiles p on p.id = s.user_id
join public.games g on g.id = s.game_id
on conflict (user_id, game_id) do nothing;

-- 3. Swap the old tables out.
drop table public.game_likes;
drop table public.saved_games;

alter table public.game_likes_new rename to game_likes;
alter table public.saved_games_new rename to saved_games;

-- 4. Indexes.
create index if not exists game_likes_game_idx
  on public.game_likes (game_id);

create index if not exists saved_games_game_idx
  on public.saved_games (game_id);

create index if not exists saved_games_user_idx
  on public.saved_games (user_id, created_at desc);

-- 5. Keep games.likes_count / games.saves_count accurate.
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

-- 6. Row level security: each user sees and changes only their own rows.
alter table public.game_likes  enable row level security;
alter table public.saved_games enable row level security;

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

-- 7. Privileges: signed-in users only. Anonymous gets nothing.
revoke all on public.game_likes  from anon;
revoke all on public.saved_games from anon;

grant select, insert, delete on public.game_likes  to authenticated;
grant select, insert, delete on public.saved_games to authenticated;

-- 8. Recalculate the public counters from the preserved rows.
update public.games g
   set likes_count = coalesce((select count(*) from public.game_likes  l where l.game_id = g.id), 0),
       saves_count = coalesce((select count(*) from public.saved_games s where s.game_id = g.id), 0);

commit;

-- 9. Verification: three columns per table, no "id".
select table_name, column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name in ('game_likes', 'saved_games')
order by table_name, ordinal_position;
