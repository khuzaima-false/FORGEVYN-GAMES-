-- ============================================================================
-- ForgeVyn.com — developer-only permissions gate
-- Run ONCE in the Supabase SQL Editor, or with the Supabase CLI.
-- Safe to run again: functions and policies are idempotent.
--
-- What this enforces in the database (not just the UI):
--   - Only accounts with a public.developer_profiles row can insert/update/
--     delete their games (publish games from AI Studio).
--   - Only developers can record ad impressions for their games.
-- ============================================================================


-- ---------------------------------------------------------------------------
-- 1. is_developer()
--    Security-definer helper. Returns true only when the signed-in user has a
--    developer profile. Used by RLS policies below.
-- ---------------------------------------------------------------------------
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


-- ---------------------------------------------------------------------------
-- 2. GAMES — publishing is a developer-only feature
-- ---------------------------------------------------------------------------
drop policy if exists "games_insert_own" on public.games;
create policy "games_insert_own"
  on public.games for insert
  to authenticated
  with check (auth.uid() = creator_id and public.is_developer());

drop policy if exists "games_update_own" on public.games;
create policy "games_update_own"
  on public.games for update
  to authenticated
  using (auth.uid() = creator_id and public.is_developer())
  with check (auth.uid() = creator_id and public.is_developer());

drop policy if exists "games_delete_own" on public.games;
create policy "games_delete_own"
  on public.games for delete
  to authenticated
  using (auth.uid() = creator_id and public.is_developer());


-- ---------------------------------------------------------------------------
-- 3. AD IMPRESSIONS — earnings data is developer-only too
-- ---------------------------------------------------------------------------
drop policy if exists "impressions_creator_insert_own" on public.ad_impressions;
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


-- ---------------------------------------------------------------------------
-- Done. Verify:
-- select proname from pg_proc where proname = 'is_developer';
-- select policyname, cmd from pg_policies
--  where schemaname = 'public' and tablename = 'games'
--  order by policyname;
-- ---------------------------------------------------------------------------
