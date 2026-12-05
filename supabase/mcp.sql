-- ============================================================================
-- ForgeVyn.com — remote MCP server schema
-- Run ONCE in the Supabase SQL Editor, or with the Supabase CLI.
-- Safe to run again: tables, columns, functions and policies are idempotent.
--
-- Enables external AI clients to authenticate with a developer MCP token and
-- deploy/update strict 9:16 games through POST /api/mcp.
-- ============================================================================


-- ---------------------------------------------------------------------------
-- 1. GAME COLUMNS — strict 9:16, versioned, with a bundle path
--    No AI tags and no 16:9 toggle: aspect_ratio is locked to '9:16'.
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


-- ---------------------------------------------------------------------------
-- 2. STORAGE CAP — make the 5 GB rule a hard database constraint
-- ---------------------------------------------------------------------------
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


-- ---------------------------------------------------------------------------
-- 3. MCP TOKENS — developers generate/revoke their own personal tokens
--    Raw tokens are never stored; only SHA-256 hashes are saved.
-- ---------------------------------------------------------------------------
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


-- ---------------------------------------------------------------------------
-- 4. mcp_authenticate(p_token_hash)
--    Security-definer helper used by the stateless HTTP endpoint. The server
--    hashes the bearer token with SHA-256 and passes only the hash here.
-- ---------------------------------------------------------------------------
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
-- Done. Verify:
-- select column_name from information_schema.columns
--  where table_schema='public' and table_name='games'
--    and column_name in ('version','updated_at','bundle_path','aspect_ratio');
-- select policyname from pg_policies
--  where schemaname='public' and tablename='mcp_tokens';
-- ---------------------------------------------------------------------------
