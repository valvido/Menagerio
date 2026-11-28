-- A second factor for colleagues' sign-in (package 9, Vonage 2FA).
--
-- After the password, a colleague (admin, management, central_ops, finops)
-- gets a code by SMS. Until our server has checked that code for this very
-- session, the access token hook gives the session no role, no person and no
-- team: every RLS policy keys on those claims, so the session reads nothing,
-- and the server's actor check (sessions.actorFor) refuses it. The token says
-- app_metadata.second_factor = 'pending' instead, which is how the sign-in
-- page knows to ask for the code. Owners and guests never do this step.
--
-- Turned on and off by the server's STAFF_2FA env flag, which the server
-- writes into second_factor_settings when it starts (off by default, so local
-- dev, the demo accounts and the e2e tests sign in as before).
--
-- How the hook is built: the hook that finds a colleague's or owner's role is
-- renamed to private.role_claims_hook, unchanged, and a new
-- private.custom_access_token_hook (the name Supabase Auth calls, see
-- config.toml) runs it and then holds the role back until the second factor is
-- done. A later change to who gets which role belongs in role_claims_hook;
-- replacing custom_access_token_hook must keep the second-factor check
-- (src/server/second-factor/__tests__ fails without it).

-- Settings ---------------------------------------------------------------------

create table private.second_factor_settings (
  id       boolean primary key default true check (id),
  required boolean not null default false
);
insert into private.second_factor_settings (id, required) values (true, false);
alter table private.second_factor_settings enable row level security;

-- Codes sent ---------------------------------------------------------------------
-- One row per code sent, for one sign-in session. Only the server writes here
-- (no policies); the hook reads it as its owner.

create table private.second_factor_codes (
  id          bigint generated always as identity primary key,
  user_id     uuid not null,
  -- The Supabase Auth session (the access token's session_id claim) the code is for.
  session_id  uuid not null,
  -- The provider's id for the code (Vonage Verify's request_id); null while sending, or when the send failed.
  request_id  text,
  sent_to     text,
  sent_at     timestamptz not null,
  expires_at  timestamptz not null,
  -- Codes tried against it, counted before each check.
  checks      integer not null default 0,
  verified_at timestamptz
);
create index second_factor_codes_user_sent on private.second_factor_codes (user_id, sent_at desc);
create index second_factor_codes_session on private.second_factor_codes (session_id, sent_at desc);
alter table private.second_factor_codes enable row level security;
revoke all on private.second_factor_settings, private.second_factor_codes from public, anon, authenticated, service_role;

-- The access token hook ----------------------------------------------------------------

alter function private.custom_access_token_hook(jsonb) rename to role_claims_hook;

create function private.custom_access_token_hook(event jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb := private.role_claims_hook(event);
  meta   jsonb := coalesce(result -> 'claims' -> 'app_metadata', '{}') - 'second_factor';
begin
  if meta ->> 'role' in ('admin', 'management', 'central_ops', 'finops')
     and coalesce((select s.required from private.second_factor_settings s), false)
     and not exists (
       select 1 from private.second_factor_codes c
       where c.user_id::text = event ->> 'user_id'
         and c.session_id::text = event -> 'claims' ->> 'session_id'
         and c.verified_at is not null
     ) then
    meta := (meta - 'role' - 'person_id' - 'team_id') || jsonb_build_object('second_factor', 'pending');
  end if;
  return jsonb_set(result, '{claims,app_metadata}', meta);
end
$$;

revoke execute on function private.custom_access_token_hook(jsonb) from public, anon, authenticated, service_role;
grant execute on function private.custom_access_token_hook(jsonb) to supabase_auth_admin;
revoke execute on function private.role_claims_hook(jsonb) from public, anon, authenticated, service_role;
