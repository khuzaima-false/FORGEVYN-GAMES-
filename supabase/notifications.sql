-- ============================================================================
-- ForgeVyn.com — notification inbox + game comments
-- Run ONCE in the Supabase SQL Editor, or with the Supabase CLI.
-- Safe to run again: tables, policies, functions and triggers are idempotent.
--
-- Rules:
--   * moderation warnings create a web notification AND optionally an email
--   * likes/comments create web notifications only, never email
--   * clients can read and mark their own notifications read, but cannot
--     insert/delete or edit notification content
-- ============================================================================


-- ---------------------------------------------------------------------------
-- 1. NOTIFICATIONS
-- ---------------------------------------------------------------------------
create table if not exists public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  actor_id   uuid references public.profiles (id) on delete set null,
  type       text not null check (char_length(trim(type)) between 1 and 60),
  title      text not null check (char_length(trim(title)) between 1 and 160),
  body       text not null check (char_length(trim(body)) between 1 and 1000),
  data       jsonb not null default '{}'::jsonb,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc);

create index if not exists notifications_unread_idx
  on public.notifications (user_id)
  where read_at is null;

alter table public.notifications enable row level security;

revoke all on public.notifications from anon, authenticated;
grant select, update on public.notifications to authenticated;

drop policy if exists "notifications_select_own" on public.notifications;
create policy "notifications_select_own"
  on public.notifications for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "notifications_update_own" on public.notifications;
create policy "notifications_update_own"
  on public.notifications for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create or replace function public.protect_notification_fields()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if coalesce(current_setting('forgevyn.internal', true), '') <> 'on'
     and coalesce(current_setting('request.jwt.claim.role', true), '')
         in ('anon', 'authenticated') then
    new.user_id    := old.user_id;
    new.actor_id   := old.actor_id;
    new.type       := old.type;
    new.title      := old.title;
    new.body       := old.body;
    new.data       := old.data;
    new.created_at := old.created_at;
  end if;

  return new;
end;
$$;

drop trigger if exists notifications_protect_fields on public.notifications;
create trigger notifications_protect_fields
  before update on public.notifications
  for each row execute function public.protect_notification_fields();

-- Internal insert helper used by server-side functions and DB triggers.
create or replace function public.insert_notification(
  p_user_id uuid,
  p_type text,
  p_title text,
  p_body text,
  p_data jsonb default '{}'::jsonb,
  p_actor_id uuid default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  if p_user_id is null or p_type is null or p_title is null or p_body is null then
    return null;
  end if;

  insert into public.notifications (user_id, actor_id, type, title, body, data)
  values (
    p_user_id,
    p_actor_id,
    left(trim(p_type), 60),
    left(trim(p_title), 160),
    left(trim(p_body), 1000),
    coalesce(p_data, '{}'::jsonb)
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.insert_notification(uuid, text, text, text, jsonb, uuid) from public;
grant execute on function public.insert_notification(uuid, text, text, text, jsonb, uuid) to service_role;

-- Moderator-only RPC used by /api/moderation/warn.
create or replace function public.create_moderation_notification(
  p_user_id uuid,
  p_title text,
  p_body text,
  p_data jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.is_moderator() then
    raise exception 'Moderator access required.' using errcode = '42501';
  end if;

  return public.insert_notification(
    p_user_id,
    'moderation_warning',
    p_title,
    p_body,
    coalesce(p_data, '{}'::jsonb),
    auth.uid()
  );
end;
$$;

revoke all on function public.create_moderation_notification(uuid, text, text, jsonb) from public;
grant execute on function public.create_moderation_notification(uuid, text, text, jsonb) to authenticated;

-- Realtime for live inbox updates.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1
         from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = 'notifications'
     ) then
    execute 'alter publication supabase_realtime add table public.notifications';
  end if;
end;
$$;


-- ---------------------------------------------------------------------------
-- 2. GAME COMMENTS (web notification source, no email)
-- ---------------------------------------------------------------------------
create table if not exists public.game_comments (
  id         uuid primary key default gen_random_uuid(),
  game_id    uuid not null references public.games (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  body       text not null check (char_length(trim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists game_comments_game_idx
  on public.game_comments (game_id, created_at desc);

alter table public.game_comments enable row level security;

revoke all on public.game_comments from anon, authenticated;
grant select on public.game_comments to anon, authenticated;
grant insert, delete on public.game_comments to authenticated;

drop policy if exists "game_comments_public_read" on public.game_comments;
create policy "game_comments_public_read"
  on public.game_comments for select
  to anon, authenticated
  using (
    exists (
      select 1
        from public.games g
       where g.id = game_id
         and (g.status = 'published' or g.creator_id = auth.uid())
    )
  );

drop policy if exists "game_comments_insert_own" on public.game_comments;
create policy "game_comments_insert_own"
  on public.game_comments for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1
        from public.games g
       where g.id = game_id
         and g.status = 'published'
         and not g.is_banned
    )
  );

drop policy if exists "game_comments_delete_own" on public.game_comments;
create policy "game_comments_delete_own"
  on public.game_comments for delete
  to authenticated
  using (auth.uid() = user_id);


-- ---------------------------------------------------------------------------
-- 3. WEB-ONLY NOTIFICATION TRIGGERS
-- ---------------------------------------------------------------------------
create or replace function public.notify_game_like()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_creator uuid;
  v_title text;
  v_username text;
begin
  select g.creator_id, g.title
    into v_creator, v_title
    from public.games g
   where g.id = new.game_id;

  if v_creator is null or v_creator = new.user_id then
    return null;
  end if;

  select username into v_username
    from public.profiles
   where id = new.user_id;

  perform public.insert_notification(
    v_creator,
    'game_like',
    'New like',
    coalesce('@' || v_username, 'Someone') || ' liked your game "' || v_title || '"',
    jsonb_build_object(
      'gameId', new.game_id,
      'actorId', new.user_id
    ),
    new.user_id
  );

  return null;
end;
$$;

drop trigger if exists game_likes_notify on public.game_likes;
create trigger game_likes_notify
  after insert on public.game_likes
  for each row execute function public.notify_game_like();

create or replace function public.notify_game_comment()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_creator uuid;
  v_title text;
  v_username text;
begin
  select g.creator_id, g.title
    into v_creator, v_title
    from public.games g
   where g.id = new.game_id;

  if v_creator is null or v_creator = new.user_id then
    return null;
  end if;

  select username into v_username
    from public.profiles
   where id = new.user_id;

  perform public.insert_notification(
    v_creator,
    'game_comment',
    'New comment',
    coalesce('@' || v_username, 'Someone') || ' commented on "' || v_title || '"',
    jsonb_build_object(
      'gameId', new.game_id,
      'commentId', new.id,
      'actorId', new.user_id
    ),
    new.user_id
  );

  return null;
end;
$$;

drop trigger if exists game_comments_notify on public.game_comments;
create trigger game_comments_notify
  after insert on public.game_comments
  for each row execute function public.notify_game_comment();


-- ---------------------------------------------------------------------------
-- Done. Verify:
-- select tablename from pg_tables where schemaname='public' and tablename in ('notifications','game_comments');
-- select proname from pg_proc where proname in ('create_moderation_notification','notify_game_like','notify_game_comment');
-- ---------------------------------------------------------------------------
