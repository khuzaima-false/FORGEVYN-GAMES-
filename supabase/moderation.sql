-- ============================================================================
-- ForgeVyn.com — moderation inbox, game bans + developer email warnings
-- Run this ONCE in the Supabase SQL Editor (paste the whole file -> Run).
-- Safe to run again: tables, columns, indexes, functions and policies are
-- idempotent.
--
-- Requires: supabase/schema.sql (profiles, games, developer_profiles).
-- This script also creates public.game_reports if you have not run
-- supabase/game-reports-crash-logs.sql yet.
--
-- After running, the owner profile @khuzaima_the_builder is added as a moderator
-- at the bottom of this file. Change that username if needed, then open /moderation.
--
-- Email warnings need these server-side variables (never commit them):
--   RESEND_API_KEY       = re_...
--   RESEND_FROM_EMAIL    = ForgeVyn <moderation@your-verified-domain.com>
-- Add them to .env.local for local development and to the Cloudflare Worker
-- (Settings -> Variables and Secrets) for production.
-- ============================================================================


-- ---------------------------------------------------------------------------
-- 1. MODERATOR ROSTER
--    Only the SQL editor / service role can add or remove moderators. There
--    are deliberately no client RLS policies on this table.
-- ---------------------------------------------------------------------------
create table if not exists public.moderators (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.moderators enable row level security;
revoke all on public.moderators from anon, authenticated;


-- ---------------------------------------------------------------------------
-- 2. is_moderator()
--    Security-definer helper used by RLS and the app. It only returns a boolean.
-- ---------------------------------------------------------------------------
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


-- ---------------------------------------------------------------------------
-- 3. GAME BAN COLUMNS
-- ---------------------------------------------------------------------------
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


-- ---------------------------------------------------------------------------
-- 4. GAME REPORTS (ensure the table exists) + MODERATOR POLICIES
-- ---------------------------------------------------------------------------
create table if not exists public.game_reports (
  id          uuid primary key default gen_random_uuid(),
  game_id     uuid not null references public.games (id) on delete cascade,
  reporter_id uuid references public.profiles (id) on delete set null,
  reason      text not null
              check (reason in ('broken', 'inappropriate', 'spam', 'clickbait', 'other')),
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
grant select, insert, update on public.game_reports to authenticated;

-- Players can file and read their own reports.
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

-- Moderators can read every report and move it through the workflow.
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


-- ---------------------------------------------------------------------------
-- 5. GAME VISIBILITY + MODERATOR UPDATE POLICIES
-- ---------------------------------------------------------------------------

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


-- ---------------------------------------------------------------------------
-- 6. MODERATION ACTIONS (immutable audit log)
-- ---------------------------------------------------------------------------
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


-- ---------------------------------------------------------------------------
-- 7. DEVELOPER EMAIL LOOKUP (moderator-only)
--    auth.users is not exposed through the API, so this security-definer
--    function returns only the target developer's email to a moderator.
-- ---------------------------------------------------------------------------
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


-- ---------------------------------------------------------------------------
-- 8. SEED THE OWNER AS A MODERATOR
-- ---------------------------------------------------------------------------
insert into public.moderators (user_id)
select id
  from public.profiles
 where lower(username) = lower('khuzaima_the_builder')
on conflict (user_id) do nothing;

-- Add another moderator:
-- insert into public.moderators (user_id)
-- select id
--   from public.profiles
--  where lower(username) = lower('another_username')
-- on conflict (user_id) do nothing;

-- Remove a moderator:
-- delete from public.moderators
--  where user_id = (
--    select id from public.profiles
--     where lower(username) = lower('another_username')
--  );

-- Verify the roster:
-- select m.user_id, p.username
--   from public.moderators m
--   join public.profiles p on p.id = m.user_id
--  order by p.username;


-- ---------------------------------------------------------------------------
-- Done. Useful moderation query:
-- select r.created_at, r.reason, r.details, g.title, p.username
--   from public.game_reports r
--   join public.games g on g.id = r.game_id
--   left join public.profiles p on p.id = r.reporter_id
--  where r.status = 'open'
--  order by r.created_at desc;
-- ---------------------------------------------------------------------------
