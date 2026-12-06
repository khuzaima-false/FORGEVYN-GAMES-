-- ============================================================================
-- ForgeVyn.com — game crash logs + game reports
-- Run this ONCE in the Supabase SQL Editor (paste the whole file -> Run).
-- Safe to run again: tables, indexes and policies are idempotent.
-- Requires supabase/schema.sql to be in place.
-- ============================================================================


-- ---------------------------------------------------------------------------
-- 1. GAME CRASH LOGS
--    Players can write a crash row (signed in or signed out). Only the
--    service role / dashboard can read the table.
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


-- ---------------------------------------------------------------------------
-- 2. GAME REPORTS
--    Signed-in players can file reports. Moderators can read every report and
--    move it through the workflow via the RLS policies in moderation.sql.
--    UPDATE must stay granted here or re-running this script would silently
--    break moderation actions.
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
-- Done. Moderation query example (service role / SQL editor):
-- select r.created_at, r.reason, r.details, g.title, p.username
--   from public.game_reports r
--   join public.games g on g.id = r.game_id
--   left join public.profiles p on p.id = r.reporter_id
--  where r.status = 'open'
--  order by r.created_at desc;
-- ---------------------------------------------------------------------------
