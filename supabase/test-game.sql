-- ForgeVyn test game: Neon Drift
-- Run once in Supabase → SQL Editor. Safe to run again (idempotent).
-- Attaches the game to your ForgeVyn account and publishes it to the feed.

insert into public.games (
  id,
  creator_id,
  title,
  description,
  hashtags,
  thumbnail_url,
  game_code,
  aspect_ratio,
  ad_mode,
  is_published
)
select
  '7f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f'::uuid,
  p.id,
  'Neon Drift',
  'Dodge the falling neon blocks, grab the green orbs, and chase your best score. A playable ForgeVyn test build for the 9:16 feed, likes and saves.',
  '{arcade,neon,reflex,test}',
  'https://forgevyn.com/games/neon-drift-thumb.svg',
  'https://forgevyn.com/games/neon-drift.html',
  '9:16',
  'normal',
  true
from public.profiles p
where lower(p.username) = lower('khuzaima_the_builder')
on conflict (id) do nothing;

-- Fallback: if that username isn't found, attach it to the first account instead.
insert into public.games (
  id,
  creator_id,
  title,
  description,
  hashtags,
  thumbnail_url,
  game_code,
  aspect_ratio,
  ad_mode,
  is_published
)
select
  '7f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f'::uuid,
  p.id,
  'Neon Drift',
  'Dodge the falling neon blocks, grab the green orbs, and chase your best score. A playable ForgeVyn test build for the 9:16 feed, likes and saves.',
  '{arcade,neon,reflex,test}',
  'https://forgevyn.com/games/neon-drift-thumb.svg',
  'https://forgevyn.com/games/neon-drift.html',
  '9:16',
  'normal',
  true
from public.profiles p
order by p.created_at asc
limit 1
on conflict (id) do nothing;

-- Confirm the row exists.
select id, title, is_published, aspect_ratio, likes_count, saves_count
from public.games
where id = '7f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f'::uuid;
