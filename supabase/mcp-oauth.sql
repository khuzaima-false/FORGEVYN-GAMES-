-- ============================================================================
-- ForgeVyn.com — OAuth 2.1 for Gemini / Connected Apps
-- Run ONCE in the Supabase SQL Editor, or with the Supabase CLI.
-- Safe to run again: tables, functions and grants are idempotent.
--
-- Gemini requires standard OAuth for remote MCP servers. This adds:
--   - OAuth authorization server metadata endpoints (route handlers serve JSON)
--   - Dynamic client registration (RFC 7591)
--   - Authorization code + PKCE + refresh tokens
--   - Opaque access tokens that map back to a developer_profiles row
-- ============================================================================


-- ---------------------------------------------------------------------------
-- 1. OAUTH TABLES
--    Only security-definer functions touch these; no direct client access.
-- ---------------------------------------------------------------------------
create table if not exists public.mcp_oauth_clients (
  client_id                  text primary key,
  client_name                text not null default '',
  redirect_uris              text[] not null,
  token_endpoint_auth_method text not null default 'none',
  client_secret_hash         text,
  created_at                 timestamptz not null default now()
);

create table if not exists public.mcp_oauth_codes (
  code_hash     text primary key,
  client_id     text not null references public.mcp_oauth_clients (client_id) on delete cascade,
  user_id       uuid not null references public.developer_profiles (id) on delete cascade,
  redirect_uri  text not null,
  code_challenge text not null,
  resource      text not null,
  scope         text not null default '',
  expires_at    timestamptz not null default (now() + interval '5 minutes'),
  used_at       timestamptz
);

create table if not exists public.mcp_oauth_tokens (
  access_token_hash  text primary key,
  refresh_token_hash text unique,
  user_id            uuid not null references public.developer_profiles (id) on delete cascade,
  client_id          text not null references public.mcp_oauth_clients (client_id) on delete cascade,
  resource           text not null,
  scope              text not null default '',
  expires_at         timestamptz not null,
  created_at         timestamptz not null default now(),
  revoked_at         timestamptz
);

create index if not exists mcp_oauth_codes_expires_idx
  on public.mcp_oauth_codes (expires_at);

create index if not exists mcp_oauth_tokens_user_idx
  on public.mcp_oauth_tokens (user_id, created_at desc);

alter table public.mcp_oauth_clients enable row level security;
alter table public.mcp_oauth_codes enable row level security;
alter table public.mcp_oauth_tokens enable row level security;

revoke all on public.mcp_oauth_clients from anon, authenticated;
revoke all on public.mcp_oauth_codes from anon, authenticated;
revoke all on public.mcp_oauth_tokens from anon, authenticated;


-- ---------------------------------------------------------------------------
-- 2. HELPERS
-- ---------------------------------------------------------------------------
create or replace function public.mcp_oauth_redirect_matches(
  p_allowed text[],
  p_redirect text
)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from unnest(coalesce(p_allowed, '{}'::text[])) as allowed
     where p_redirect = allowed
        or (allowed like '%*' and p_redirect like replace(allowed, '*', '%'))
  );
$$;

revoke all on function public.mcp_oauth_redirect_matches(text[], text) from public;
grant execute on function public.mcp_oauth_redirect_matches(text[], text) to anon, authenticated;

create or replace function public.mcp_oauth_validate_resource(p_resource text)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select p_resource in (
    'https://forgevyn.com/api/mcp',
    'https://forgevyn.com/api/mcp/',
    'http://localhost:3000/api/mcp',
    'http://127.0.0.1:3000/api/mcp'
  );
$$;

revoke all on function public.mcp_oauth_validate_resource(text) from public;
grant execute on function public.mcp_oauth_validate_resource(text) to anon, authenticated;

create or replace function public.mcp_oauth_new_secret()
returns text
language sql
volatile
set search_path = public, pg_temp
as $$
  select replace(gen_random_uuid()::text, '-', '')
      || replace(gen_random_uuid()::text, '-', '');
$$;

revoke all on function public.mcp_oauth_new_secret() from public;


-- ---------------------------------------------------------------------------
-- 3. DCR — POST /api/oauth/register
-- ---------------------------------------------------------------------------
create or replace function public.mcp_oauth_register_client(
  p_redirect_uris text[],
  p_client_name text default '',
  p_token_endpoint_auth_method text default 'none'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_client_id     text;
  v_client_secret text;
  v_uri           text;
begin
  if coalesce(array_length(p_redirect_uris, 1), 0) = 0 then
    raise exception 'At least one redirect_uri is required.' using errcode = '22023';
  end if;

  if array_length(p_redirect_uris, 1) > 10 then
    raise exception 'Too many redirect URIs (maximum 10).' using errcode = '22023';
  end if;

  foreach v_uri in array p_redirect_uris loop
    if v_uri is null
       or char_length(v_uri) > 2000
       or (v_uri not like 'https://%' and v_uri not like 'http://localhost:%' and v_uri not like 'http://127.0.0.1:%') then
      raise exception 'Invalid redirect URI: %. Use HTTPS or localhost.', coalesce(v_uri, 'null') using errcode = '22023';
    end if;
  end loop;

  v_client_id := 'fv_oauth_' || public.mcp_oauth_new_secret();
  v_client_secret := public.mcp_oauth_new_secret();

  insert into public.mcp_oauth_clients (
    client_id,
    client_name,
    redirect_uris,
    token_endpoint_auth_method,
    client_secret_hash
  ) values (
    v_client_id,
    left(coalesce(nullif(trim(p_client_name), ''), 'MCP client'), 120),
    p_redirect_uris,
    case
      when p_token_endpoint_auth_method in ('none', 'client_secret_post', 'client_secret_basic')
        then p_token_endpoint_auth_method
      else 'none'
    end,
    encode(sha256(convert_to(v_client_secret, 'UTF8')), 'hex')
  );

  return jsonb_build_object(
    'client_id', v_client_id,
    'client_secret', v_client_secret,
    'client_name', left(coalesce(nullif(trim(p_client_name), ''), 'MCP client'), 120),
    'redirect_uris', to_jsonb(p_redirect_uris),
    'token_endpoint_auth_method', p_token_endpoint_auth_method,
    'grant_types', to_jsonb(array['authorization_code', 'refresh_token']),
    'response_types', to_jsonb(array['code'])
  );
end;
$$;

revoke all on function public.mcp_oauth_register_client(text[], text, text) from public;
grant execute on function public.mcp_oauth_register_client(text[], text, text) to anon, authenticated;


-- ---------------------------------------------------------------------------
-- 4. AUTHORIZATION — called by /oauth/authorize after consent
-- ---------------------------------------------------------------------------
create or replace function public.mcp_oauth_create_code(
  p_client_id text,
  p_redirect_uri text,
  p_code_challenge text,
  p_resource text,
  p_scope text default ''
)
returns text
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_client  public.mcp_oauth_clients%rowtype;
  v_code    text;
  v_scope   text;
begin
  if v_user_id is null then
    raise exception 'Sign in to ForgeVyn first.' using errcode = '42501';
  end if;

  if not public.mcp_oauth_validate_resource(p_resource) then
    raise exception 'Invalid OAuth resource.' using errcode = '22023';
  end if;

  if char_length(coalesce(p_code_challenge, '')) < 40
     or char_length(p_code_challenge) > 128 then
    raise exception 'Invalid PKCE code challenge.' using errcode = '22023';
  end if;

  select * into v_client
    from public.mcp_oauth_clients
   where client_id = p_client_id;

  if not found then
    raise exception 'Unknown OAuth client.' using errcode = '22023';
  end if;

  if not public.mcp_oauth_redirect_matches(v_client.redirect_uris, p_redirect_uri) then
    raise exception 'redirect_uri is not registered for this client.' using errcode = '22023';
  end if;

  if not exists (select 1 from public.developer_profiles where id = v_user_id) then
    raise exception 'A developer account is required.' using errcode = '42501';
  end if;

  v_code := public.mcp_oauth_new_secret();

  if nullif(trim(coalesce(p_scope, '')), '') is not null then
    v_scope := left(trim(p_scope), 200);
  else
    v_scope := 'mcp.read mcp.deploy';
  end if;

  insert into public.mcp_oauth_codes (
    code_hash,
    client_id,
    user_id,
    redirect_uri,
    code_challenge,
    resource,
    scope
  ) values (
    encode(sha256(convert_to(v_code, 'UTF8')), 'hex'),
    p_client_id,
    v_user_id,
    p_redirect_uri,
    p_code_challenge,
    p_resource,
    v_scope
  );

  return v_code;
end;
$$;

revoke all on function public.mcp_oauth_create_code(text, text, text, text, text) from public;
grant execute on function public.mcp_oauth_create_code(text, text, text, text, text) to authenticated;


-- ---------------------------------------------------------------------------
-- 5. TOKEN EXCHANGE
-- ---------------------------------------------------------------------------
create or replace function public.mcp_oauth_exchange_code(
  p_code_hash text,
  p_client_id text,
  p_redirect_uri text,
  p_resource text,
  p_code_challenge text,
  p_client_secret text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_client  public.mcp_oauth_clients%rowtype;
  v_code    public.mcp_oauth_codes%rowtype;
  v_access  text;
  v_refresh text;
begin
  select * into v_client
    from public.mcp_oauth_clients
   where client_id = p_client_id;

  if not found then
    return null;
  end if;

  if v_client.token_endpoint_auth_method <> 'none' then
    if p_client_secret is null
       or encode(sha256(convert_to(p_client_secret, 'UTF8')), 'hex') is distinct from v_client.client_secret_hash then
      return null;
    end if;
  end if;

  update public.mcp_oauth_codes
     set used_at = now()
   where code_hash = p_code_hash
     and client_id = p_client_id
     and redirect_uri = p_redirect_uri
     and resource = p_resource
     and code_challenge = p_code_challenge
     and used_at is null
     and expires_at > now()
  returning * into v_code;

  if not found then
    return null;
  end if;

  v_access := public.mcp_oauth_new_secret();
  v_refresh := public.mcp_oauth_new_secret();

  insert into public.mcp_oauth_tokens (
    access_token_hash,
    refresh_token_hash,
    user_id,
    client_id,
    resource,
    scope,
    expires_at
  ) values (
    encode(sha256(convert_to(v_access, 'UTF8')), 'hex'),
    encode(sha256(convert_to(v_refresh, 'UTF8')), 'hex'),
    v_code.user_id,
    p_client_id,
    p_resource,
    v_code.scope,
    now() + interval '7 days'
  );

  return jsonb_build_object(
    'access_token', v_access,
    'refresh_token', v_refresh,
    'token_type', 'Bearer',
    'expires_in', 604800,
    'scope', v_code.scope,
    'resource', p_resource
  );
end;
$$;

revoke all on function public.mcp_oauth_exchange_code(text, text, text, text, text, text) from public;
grant execute on function public.mcp_oauth_exchange_code(text, text, text, text, text, text) to anon, authenticated;


-- ---------------------------------------------------------------------------
-- 6. ACCESS TOKEN AUTH — used by /api/mcp
-- ---------------------------------------------------------------------------
create or replace function public.mcp_oauth_authenticate(
  p_token_hash text,
  p_resource text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  result jsonb;
begin
  if not public.mcp_oauth_validate_resource(p_resource) then
    return null;
  end if;

  select jsonb_build_object(
    'userId', t.user_id,
    'developerName', dp.developer_name,
    'teamName', dp.team_name,
    'storageUsedBytes', dp.storage_used_bytes,
    'storageLimitBytes', dp.storage_limit_bytes,
    'remainingBytes', greatest(dp.storage_limit_bytes - dp.storage_used_bytes, 0),
    'scope', t.scope
  )
    into result
    from public.mcp_oauth_tokens t
    join public.developer_profiles dp on dp.id = t.user_id
   where t.access_token_hash = p_token_hash
     and t.resource = p_resource
     and t.revoked_at is null
     and t.expires_at > now();

  return result;
end;
$$;

revoke all on function public.mcp_oauth_authenticate(text, text) from public;
grant execute on function public.mcp_oauth_authenticate(text, text) to anon, authenticated;


-- ---------------------------------------------------------------------------
-- 7. REFRESH + REVOKE
-- ---------------------------------------------------------------------------
create or replace function public.mcp_oauth_refresh(
  p_refresh_token_hash text,
  p_client_id text,
  p_resource text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_token  public.mcp_oauth_tokens%rowtype;
  v_access text;
begin
  if not public.mcp_oauth_validate_resource(p_resource) then
    return null;
  end if;

  select * into v_token
    from public.mcp_oauth_tokens
   where refresh_token_hash = p_refresh_token_hash
     and client_id = p_client_id
     and resource = p_resource
     and revoked_at is null
   for update;

  if not found then
    return null;
  end if;

  v_access := public.mcp_oauth_new_secret();

  update public.mcp_oauth_tokens
     set access_token_hash = encode(sha256(convert_to(v_access, 'UTF8')), 'hex'),
         expires_at = now() + interval '7 days'
   where refresh_token_hash = p_refresh_token_hash;

  return jsonb_build_object(
    'access_token', v_access,
    'refresh_token', null,
    'token_type', 'Bearer',
    'expires_in', 604800,
    'scope', v_token.scope,
    'resource', p_resource
  );
end;
$$;

revoke all on function public.mcp_oauth_refresh(text, text, text) from public;
grant execute on function public.mcp_oauth_refresh(text, text, text) to anon, authenticated;

create or replace function public.mcp_oauth_revoke(p_token_hash text)
returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
begin
  update public.mcp_oauth_tokens
     set revoked_at = now()
   where access_token_hash = p_token_hash
      or refresh_token_hash = p_token_hash;
end;
$$;

revoke all on function public.mcp_oauth_revoke(text) from public;
grant execute on function public.mcp_oauth_revoke(text) to anon, authenticated;


-- ---------------------------------------------------------------------------
-- Done. Verify:
-- select proname from pg_proc where proname like 'mcp_oauth_%';
-- ---------------------------------------------------------------------------
