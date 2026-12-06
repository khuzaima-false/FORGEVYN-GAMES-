-- ============================================================================
-- ForgeVyn.com — Studio library, earnings ledger and clickbait reporting
-- Run ONCE in the Supabase SQL Editor, or with the Supabase CLI.
-- Safe to run again: tables, columns, functions, policies and triggers are
-- idempotent.
--
-- Adds:
--   * games.status: draft | published | banned (banned games are locked)
--   * personal library RPCs (rename, thumbnail, publish, delete)
--   * play + active play_seconds tracking through RPC only
--   * monetization requests and a backend-only NUMERIC ad revenue ledger
--   * 'clickbait' report reason
-- ============================================================================


-- ---------------------------------------------------------------------------
-- 1. GAME STATUS + THUMBNAIL PATH
-- ---------------------------------------------------------------------------
alter table public.games
  add column if not exists status text not null default 'draft'
    check (status in ('draft', 'published', 'banned')),
  add column if not exists thumbnail_path text not null default '';

update public.games
   set status = case
     when is_banned then 'banned'
     when is_published then 'published'
     else 'draft'
   end
 where status is distinct from case
     when is_banned then 'banned'
     when is_published then 'published'
     else 'draft'
   end;

create or replace function public.sync_game_status()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'banned' then
      new.is_banned := true;
      new.is_published := false;
    elsif new.status = 'published' then
      new.is_banned := false;
      new.is_published := true;
    else
      new.is_banned := false;
      new.is_published := false;
    end if;
  elsif new.status is distinct from old.status then
    if new.status = 'banned' then
      new.is_banned := true;
      new.is_published := false;
    elsif new.status = 'published' then
      new.is_banned := false;
      new.is_published := true;
    else
      new.is_banned := false;
      new.is_published := false;
    end if;
  elsif new.is_banned is distinct from old.is_banned then
    if new.is_banned then
      new.status := 'banned';
      new.is_published := false;
    else
      new.status := 'published';
      new.is_published := true;
    end if;
  elsif new.is_published is distinct from old.is_published then
    if new.is_published then
      new.status := 'published';
      new.is_banned := false;
    else
      new.status := 'draft';
      new.is_banned := false;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists games_sync_status on public.games;
create trigger games_sync_status
  before insert or update of status, is_banned, is_published
  on public.games
  for each row execute function public.sync_game_status();

-- Banned games are immutable for creators; moderators may still restore them.
drop policy if exists "games_lock_banned_update" on public.games;
create policy "games_lock_banned_update"
  on public.games
  as restrictive
  for update
  to anon, authenticated
  using (status <> 'banned' or public.is_moderator());

drop policy if exists "games_lock_banned_delete" on public.games;
create policy "games_lock_banned_delete"
  on public.games
  as restrictive
  for delete
  to anon, authenticated
  using (status <> 'banned' or public.is_moderator());


-- ---------------------------------------------------------------------------
-- 2. CLICKBAIT REPORT REASON
-- ---------------------------------------------------------------------------
do $$
declare
  v_constraint record;
begin
  for v_constraint in
    select conname
      from pg_constraint
     where conrelid = 'public.game_reports'::regclass
       and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%reason%'
  loop
    execute format('alter table public.game_reports drop constraint %I', v_constraint.conname);
  end loop;

  if not exists (
    select 1 from pg_constraint
     where conname = 'game_reports_reason_valid'
       and conrelid = 'public.game_reports'::regclass
  ) then
    alter table public.game_reports
      add constraint game_reports_reason_valid
      check (reason in ('broken', 'inappropriate', 'spam', 'clickbait', 'other'));
  end if;
end;
$$;


-- ---------------------------------------------------------------------------
-- 3. MONETIZATION STATUS
-- ---------------------------------------------------------------------------
alter table public.developer_profiles
  add column if not exists monetization_status text not null default 'pending'
    check (monetization_status in ('pending', 'requested', 'approved', 'rejected'));

create or replace function public.protect_developer_storage()
returns trigger
language plpgsql
set search_path = public, pg_temp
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
    new.monetization_status := 'pending';
  else
    new.storage_used_bytes  := old.storage_used_bytes;
    new.storage_limit_bytes := old.storage_limit_bytes;
    new.created_at          := old.created_at;
    new.monetization_status := old.monetization_status;
  end if;

  return new;
end;
$$;

drop trigger if exists developer_profiles_protect on public.developer_profiles;
create trigger developer_profiles_protect
  before insert or update on public.developer_profiles
  for each row execute function public.protect_developer_storage();


-- ---------------------------------------------------------------------------
-- 4. PLAY + AD EVENT TABLES (writes only through security-definer RPCs)
-- ---------------------------------------------------------------------------
create table if not exists public.game_play_sessions (
  game_id           uuid not null references public.games (id) on delete cascade,
  session_id        text not null,
  last_active_seconds integer not null default 0 check (last_active_seconds >= 0),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  primary key (game_id, session_id)
);

create table if not exists public.game_play_stats (
  game_id            uuid primary key references public.games (id) on delete cascade,
  creator_id         uuid not null references public.profiles (id) on delete cascade,
  plays              bigint not null default 0 check (plays >= 0),
  active_play_seconds bigint not null default 0 check (active_play_seconds >= 0),
  updated_at         timestamptz not null default now()
);

create table if not exists public.ad_events (
  id               uuid primary key default gen_random_uuid(),
  kind             text not null check (kind in ('feed_card', 'revive', 'reward')),
  game_id          uuid references public.games (id) on delete cascade,
  creator_id       uuid references public.profiles (id) on delete cascade,
  group_key        text not null default '',
  group_game_ids   uuid[] not null default '{}',
  gross_amount     numeric(14,6) not null check (gross_amount >= 0),
  settled_at       timestamptz,
  created_at       timestamptz not null default now()
);

create unique index if not exists ad_events_feed_group_unique
  on public.ad_events (group_key)
  where kind = 'feed_card';

create table if not exists public.ad_revenue_ledger (
  seq           bigint generated by default as identity unique,
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references public.ad_events (id) on delete cascade,
  creator_id    uuid not null references public.profiles (id) on delete cascade,
  source_game_id uuid references public.games (id) on delete set null,
  kind          text not null check (kind in ('feed_card', 'revive', 'reward')),
  amount        numeric(14,6) not null check (amount >= 0),
  formula       text not null default '',
  created_at    timestamptz not null default now(),
  constraint ad_revenue_ledger_unique
    unique (event_id, creator_id, source_game_id, kind)
);

alter table public.game_play_sessions enable row level security;
alter table public.game_play_stats enable row level security;
alter table public.ad_events enable row level security;
alter table public.ad_revenue_ledger enable row level security;

revoke all on public.game_play_sessions from anon, authenticated;
revoke all on public.game_play_stats from anon, authenticated;
revoke all on public.ad_events from anon, authenticated;
revoke all on public.ad_revenue_ledger from anon, authenticated;

grant select on public.game_play_stats to authenticated;
grant select on public.ad_revenue_ledger to authenticated;

drop policy if exists "play_stats_creator_read" on public.game_play_stats;
create policy "play_stats_creator_read"
  on public.game_play_stats for select
  to authenticated
  using (creator_id = auth.uid());

drop policy if exists "ad_ledger_creator_read" on public.ad_revenue_ledger;
create policy "ad_ledger_creator_read"
  on public.ad_revenue_ledger for select
  to authenticated
  using (creator_id = auth.uid());


-- ---------------------------------------------------------------------------
-- 5. RPC HELPER: resolve an MCP token hash to a developer id
-- ---------------------------------------------------------------------------
create or replace function public.mcp_resolve_developer(p_token_hash text)
returns uuid
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid;
begin
  if p_token_hash is null or char_length(p_token_hash) <> 64 then
    return null;
  end if;

  select user_id into v_user_id
    from public.mcp_tokens
   where token_hash = lower(p_token_hash)
   limit 1;

  if v_user_id is null then
    select user_id into v_user_id
      from public.mcp_oauth_tokens
     where access_token_hash = lower(p_token_hash)
       and revoked_at is null
       and expires_at > now()
     limit 1;
  end if;

  if v_user_id is null then
    return null;
  end if;

  if not exists (select 1 from public.developer_profiles where id = v_user_id) then
    return null;
  end if;

  return v_user_id;
end;
$$;

revoke all on function public.mcp_resolve_developer(text) from public;
grant execute on function public.mcp_resolve_developer(text) to anon, authenticated;


-- ---------------------------------------------------------------------------
-- 6. MCP list_games
-- ---------------------------------------------------------------------------
create or replace function public.mcp_list_games(p_token_hash text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := public.mcp_resolve_developer(p_token_hash);
  v_result  jsonb;
begin
  if v_user_id is null then
    return null;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', g.id,
        'title', g.title,
        'status', g.status,
        'version', g.version,
        'storageBytes', g.storage_bytes,
        'updatedAt', g.updated_at
      )
      order by g.updated_at desc
    ),
    '[]'::jsonb
  )
    into v_result
    from public.games g
   where g.creator_id = v_user_id;

  return v_result;
end;
$$;

revoke all on function public.mcp_list_games(text) from public;
grant execute on function public.mcp_list_games(text) to anon, authenticated;


-- ---------------------------------------------------------------------------
-- 7. STUDIO LIBRARY RPCs
-- ---------------------------------------------------------------------------
create or replace function public.library_rename_game(
  p_game_id uuid,
  p_title text
)
returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_title text := nullif(trim(p_title), '');
begin
  if auth.uid() is null or not public.is_developer() then
    raise exception 'Developer access required.' using errcode = '42501';
  end if;

  if v_title is null or char_length(v_title) > 120 then
    raise exception 'Title must be 1-120 characters.' using errcode = '22023';
  end if;

  update public.games
     set title = v_title
   where id = p_game_id
     and creator_id = auth.uid()
     and status <> 'banned';

  if not found then
    raise exception 'Game not found or locked.' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.library_set_thumbnail(
  p_game_id uuid,
  p_thumbnail_url text,
  p_thumbnail_path text,
  p_thumbnail_bytes bigint
)
returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_game public.games%rowtype;
  v_delta bigint;
  v_used bigint;
  v_limit bigint;
begin
  if auth.uid() is null or not public.is_developer() then
    raise exception 'Developer access required.' using errcode = '42501';
  end if;

  select * into v_game
    from public.games
   where id = p_game_id
     and creator_id = auth.uid()
     and status <> 'banned';

  if not found then
    raise exception 'Game not found or locked.' using errcode = '42501';
  end if;

  v_delta := greatest(coalesce(p_thumbnail_bytes, 0), 0) - coalesce(v_game.asset_bytes, 0);

  select storage_used_bytes, storage_limit_bytes
    into v_used, v_limit
    from public.developer_profiles
   where id = auth.uid();

  if v_used + v_delta > v_limit then
    raise exception 'Storage limit exceeded.' using errcode = '54000';
  end if;

  update public.games
     set thumbnail_url = p_thumbnail_url,
         thumbnail_path = coalesce(p_thumbnail_path, ''),
         asset_bytes = greatest(coalesce(p_thumbnail_bytes, 0), 0)
   where id = p_game_id
     and creator_id = auth.uid()
     and status <> 'banned';
end;
$$;

create or replace function public.library_set_published(
  p_game_id uuid,
  p_published boolean
)
returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_game public.games%rowtype;
begin
  if auth.uid() is null or not public.is_developer() then
    raise exception 'Developer access required.' using errcode = '42501';
  end if;

  select * into v_game
    from public.games
   where id = p_game_id
     and creator_id = auth.uid()
     and status <> 'banned';

  if not found then
    raise exception 'Game not found or locked.' using errcode = '42501';
  end if;

  if p_published and coalesce(v_game.game_code, '') = '' then
    raise exception 'This game has no playable build yet.' using errcode = '22023';
  end if;

  update public.games
     set status = case when p_published then 'published' else 'draft' end
   where id = p_game_id
     and creator_id = auth.uid()
     and status <> 'banned';
end;
$$;

create or replace function public.library_delete_game(p_game_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.is_developer() then
    raise exception 'Developer access required.' using errcode = '42501';
  end if;

  delete from public.games
   where id = p_game_id
     and creator_id = auth.uid()
     and status <> 'banned';

  if not found then
    raise exception 'Game not found or locked.' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.library_rename_game(uuid, text) from public;
revoke all on function public.library_set_thumbnail(uuid, text, text, bigint) from public;
revoke all on function public.library_set_published(uuid, boolean) from public;
revoke all on function public.library_delete_game(uuid) from public;

grant execute on function public.library_rename_game(uuid, text) to authenticated;
grant execute on function public.library_set_thumbnail(uuid, text, text, bigint) to authenticated;
grant execute on function public.library_set_published(uuid, boolean) to authenticated;
grant execute on function public.library_delete_game(uuid) to authenticated;


-- ---------------------------------------------------------------------------
-- 8. PLAY TRACKING
-- ---------------------------------------------------------------------------
create or replace function public.record_game_play(
  p_game_id uuid,
  p_session_id text,
  p_active_seconds integer
)
returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_game public.games%rowtype;
  v_session_id text := nullif(trim(p_session_id), '');
  v_seconds integer := greatest(coalesce(p_active_seconds, 0), 0);
  v_new boolean := false;
  v_last integer := 0;
  v_delta integer;
begin
  if v_session_id is null or char_length(v_session_id) > 100 then
    raise exception 'Invalid play session.' using errcode = '22023';
  end if;

  select * into v_game
    from public.games
   where id = p_game_id
     and status = 'published'
     and not is_banned;

  if not found then
    raise exception 'Game is not available.' using errcode = '22023';
  end if;

  insert into public.game_play_sessions (game_id, session_id, last_active_seconds)
  values (p_game_id, v_session_id, least(v_seconds, 86400))
  on conflict (game_id, session_id) do nothing
  returning true into v_new;

  if v_new is null then
    select last_active_seconds into v_last
      from public.game_play_sessions
     where game_id = p_game_id
       and session_id = v_session_id;
  end if;

  v_delta := least(greatest(v_seconds - v_last, 0), 300);

  update public.game_play_sessions
     set last_active_seconds = v_last + v_delta,
         updated_at = now()
   where game_id = p_game_id
     and session_id = v_session_id;

  insert into public.game_play_stats (game_id, creator_id, plays, active_play_seconds)
  values (
    p_game_id,
    v_game.creator_id,
    case when v_new then 1 else 0 end,
    v_delta
  )
  on conflict (game_id) do update
     set plays = public.game_play_stats.plays + case when v_new then 1 else 0 end,
         active_play_seconds = public.game_play_stats.active_play_seconds + excluded.active_play_seconds,
         updated_at = now();
end;
$$;

revoke all on function public.record_game_play(uuid, text, integer) from public;
grant execute on function public.record_game_play(uuid, text, integer) to anon, authenticated;


-- ---------------------------------------------------------------------------
-- 9. AD EVENTS + BACKEND-ONLY NUMERIC LEDGER
-- ---------------------------------------------------------------------------
create or replace function public.record_feed_ad_event(
  p_group_key text,
  p_game_ids uuid[]
)
returns boolean
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_key text := left(nullif(trim(p_group_key), ''), 200);
  v_count integer := coalesce(array_length(p_game_ids, 1), 0);
  v_event_id uuid;
begin
  if v_key is null or v_count = 0 or v_count > 6 then
    return false;
  end if;

  if exists (
    select 1
      from unnest(p_game_ids) gid
      join public.games g on g.id = gid
     where g.status <> 'published' or g.is_banned
  ) then
    return false;
  end if;

  insert into public.ad_events (kind, group_key, group_game_ids, gross_amount)
  values ('feed_card', v_key, p_game_ids, (5.0000 / 1000)::numeric(14,6))
  on conflict (group_key) where kind = 'feed_card' do nothing
  returning id into v_event_id;

  return v_event_id is not null;
end;
$$;

create or replace function public.record_ad_hook_event(
  p_game_id uuid,
  p_kind text
)
returns boolean
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_game public.games%rowtype;
  v_event_id uuid;
begin
  if p_kind not in ('revive', 'reward') then
    return false;
  end if;

  select * into v_game
    from public.games
   where id = p_game_id
     and status = 'published'
     and not is_banned;

  if not found then
    return false;
  end if;

  insert into public.ad_events (
    kind, game_id, creator_id, group_key, gross_amount
  ) values (
    p_kind,
    p_game_id,
    v_game.creator_id,
    '',
    (10.0000 / 1000)::numeric(14,6)
  )
  returning id into v_event_id;

  return v_event_id is not null;
end;
$$;

create or replace function public.request_monetization()
returns text
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_status text;
  v_plays bigint;
  v_seconds bigint;
begin
  if v_user_id is null or not public.is_developer() then
    raise exception 'Developer access required.' using errcode = '42501';
  end if;

  select monetization_status into v_status
    from public.developer_profiles
   where id = v_user_id;

  if v_status in ('approved', 'requested') then
    return v_status;
  end if;

  select
    coalesce(sum(plays), 0),
    coalesce(sum(active_play_seconds), 0)
    into v_plays, v_seconds
    from public.game_play_stats
   where creator_id = v_user_id;

  if v_plays < 10000 or v_seconds < 600000 then
    raise exception 'Need at least 10,000 plays and 10,000 minutes of play time.' using errcode = '22023';
  end if;

  perform set_config('forgevyn.internal', 'on', true);
  update public.developer_profiles
     set monetization_status = 'requested'
   where id = v_user_id;
  perform set_config('forgevyn.internal', 'off', true);

  return 'requested';
end;
$$;

create or replace function public.settle_ad_revenue()
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_event record;
  v_row record;
  v_total numeric;
  v_pool numeric;
  v_amount numeric;
  v_start_seq bigint;
  v_count integer := 0;
begin
  select coalesce(max(seq), 0) into v_start_seq
    from public.ad_revenue_ledger;

  for v_event in
    select * from public.ad_events
     where settled_at is null
     order by created_at
       for update skip locked
  loop
    if v_event.kind = 'feed_card' then
      select coalesce(sum(s.active_play_seconds), 0) into v_total
        from unnest(v_event.group_game_ids) gid
        join public.game_play_stats s on s.game_id = gid;

      if coalesce(v_total, 0) > 0 then
        v_pool := round(v_event.gross_amount * 0.65, 6);

        for v_row in
          select g.id as game_id,
                 g.creator_id,
                 coalesce(s.active_play_seconds, 0) as seconds,
                 dp.monetization_status
            from unnest(v_event.group_game_ids) gid
            join public.games g on g.id = gid
            left join public.game_play_stats s on s.game_id = gid
            left join public.developer_profiles dp on dp.id = g.creator_id
        loop
          if v_row.monetization_status = 'approved' and v_row.seconds > 0 then
            v_amount := round(v_pool * (v_row.seconds::numeric / v_total), 6);

            insert into public.ad_revenue_ledger (
              event_id, creator_id, source_game_id, kind, amount, formula
            ) values (
              v_event.id,
              v_row.creator_id,
              v_row.game_id,
              'feed_card',
              v_amount,
              '65% feed-card pool weighted by active play_seconds across the 6-game group'
            )
            on conflict do nothing;
          end if;
        end loop;
      end if;
    elsif v_event.kind in ('revive', 'reward') then
      select g.creator_id, dp.monetization_status
        into v_row
        from public.games g
        join public.developer_profiles dp on dp.id = g.creator_id
       where g.id = v_event.game_id;

      if found and v_row.monetization_status = 'approved' then
        v_amount := round(v_event.gross_amount * 0.65, 6);

        insert into public.ad_revenue_ledger (
          event_id, creator_id, source_game_id, kind, amount, formula
        ) values (
          v_event.id,
          v_row.creator_id,
          v_event.game_id,
          v_event.kind,
          v_amount,
          '100% of the 65% creator share for this game''s rewarded ad hook'
        )
        on conflict do nothing;
      end if;
    end if;

    update public.ad_events
       set settled_at = now()
     where id = v_event.id;

    v_count := v_count + 1;
  end loop;

  if exists (select 1 from public.ad_revenue_ledger where seq > v_start_seq) then
    perform set_config('forgevyn.internal', 'on', true);

    update public.profiles p
       set balance = p.balance + x.total
      from (
        select creator_id, round(sum(amount), 2) as total
          from public.ad_revenue_ledger
         where seq > v_start_seq
         group by creator_id
      ) x
     where p.id = x.creator_id;

    perform set_config('forgevyn.internal', 'off', true);
  end if;

  return v_count;
end;
$$;

revoke all on function public.record_feed_ad_event(text, uuid[]) from public;
revoke all on function public.record_ad_hook_event(uuid, text) from public;
revoke all on function public.request_monetization() from public;
revoke all on function public.settle_ad_revenue() from public;

grant execute on function public.record_feed_ad_event(text, uuid[]) to anon, authenticated;
grant execute on function public.record_ad_hook_event(uuid, text) to anon, authenticated;
grant execute on function public.request_monetization() to authenticated;
grant execute on function public.settle_ad_revenue() to authenticated;


-- ---------------------------------------------------------------------------
-- 10. STORAGE BUCKET FOR THUMBNAILS
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('game-thumbnails', 'game-thumbnails', true)
on conflict (id) do nothing;

drop policy if exists "game_thumbnails_public_read" on storage.objects;
create policy "game_thumbnails_public_read"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'game-thumbnails');

drop policy if exists "game_thumbnails_owner_insert" on storage.objects;
create policy "game_thumbnails_owner_insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'game-thumbnails'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "game_thumbnails_owner_update" on storage.objects;
create policy "game_thumbnails_owner_update"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'game-thumbnails'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'game-thumbnails'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "game_thumbnails_owner_delete" on storage.objects;
create policy "game_thumbnails_owner_delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'game-thumbnails'
    and (storage.foldername(name))[1] = auth.uid()::text
  );


-- ---------------------------------------------------------------------------
-- Done. Verify:
-- select column_name from information_schema.columns
--  where table_schema='public' and table_name='games'
--    and column_name in ('status','thumbnail_path');
-- select proname from pg_proc where proname like '%monetization%' or proname like '%ad_revenue%';
-- ---------------------------------------------------------------------------
