-- ============================================================================
-- ForgeVyn.com — 5 GB per-developer storage quota
-- Run this ONCE in the Supabase SQL Editor (paste the whole file -> Run).
-- Safe to run again: it recalculates usage and recreates the same trigger.
-- Requires supabase/schema.sql and supabase/developer-profiles.sql.
-- ============================================================================

begin;

-- The migration itself is a trusted server-side change.
select set_config('forgevyn.internal', 'on', true);

-- Remove the old guard while the quotas are rewritten; it is recreated below.
drop trigger if exists developer_profiles_protect on public.developer_profiles;


-- ---------------------------------------------------------------------------
-- 1. Give every developer at least 5 GB (larger paid limits are preserved).
-- ---------------------------------------------------------------------------
alter table public.developer_profiles
  add column if not exists storage_used_bytes bigint not null default 0
    check (storage_used_bytes >= 0),
  add column if not exists storage_limit_bytes bigint not null default 5368709120
    check (storage_limit_bytes > 0);

alter table public.developer_profiles
  alter column storage_limit_bytes set default 5368709120;

update public.developer_profiles
   set storage_limit_bytes = 5368709120
 where storage_limit_bytes < 5368709120;


-- ---------------------------------------------------------------------------
-- 2. Keep the storage fields server-managed (clients cannot fake usage).
-- ---------------------------------------------------------------------------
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


-- ---------------------------------------------------------------------------
-- 3. Per-game storage = content actually held in ForgeVyn.
--    game_code (generated HTML/JS) + inline data-URI assets + uploaded assets.
-- ---------------------------------------------------------------------------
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


-- ---------------------------------------------------------------------------
-- 4. Human-readable size for quota errors.
-- ---------------------------------------------------------------------------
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


-- ---------------------------------------------------------------------------
-- 5. Recalculate current usage from the games table.
-- ---------------------------------------------------------------------------
update public.developer_profiles
   set storage_used_bytes = 0;

update public.developer_profiles dp
   set storage_used_bytes = coalesce((
     select sum(g.storage_bytes)::bigint
     from public.games g
     where g.creator_id = dp.id
   ), 0);


-- ---------------------------------------------------------------------------
-- 6. Maintain and enforce the quota on every save, update and delete.
--    The exception aborts the whole statement, so an over-quota game never
--    lands in the database.
-- ---------------------------------------------------------------------------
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
    -- Move the old usage off the previous creator before charging the new one.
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

select set_config('forgevyn.internal', 'off', true);

commit;


-- ---------------------------------------------------------------------------
-- Verification: usage should equal the sum of each creator's game bytes.
-- ---------------------------------------------------------------------------
select
  dp.developer_name,
  dp.storage_used_bytes,
  dp.storage_limit_bytes,
  coalesce(sum(g.storage_bytes), 0)::bigint as game_bytes
from public.developer_profiles dp
left join public.games g on g.creator_id = dp.id
group by dp.id, dp.developer_name, dp.storage_used_bytes, dp.storage_limit_bytes
order by dp.developer_name;
