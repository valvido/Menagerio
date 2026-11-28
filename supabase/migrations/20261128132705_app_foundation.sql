-- Menagerio's own tables: cases, jobs and the link between them, who helps on a
-- job, the guest's messages, the timeline of events, the playbook rules and the
-- queue of SMS and emails to send. Words follow GLOSSARY.md.
--
-- Access. Only our server writes (service_role). Signed-in people read, by the
-- role in auth.jwt() -> 'app_metadata'. The access token hook below sets it at
-- every sign-in; only our server can set it otherwise.
--   admin       everything, including Arbio's tables
--   management  the jobs handed to their team, held by them or that they help
--               on; the cases and events of those jobs; the playbook; Arbio's
--               tables except guest conversations. Never the guest's messages.
--   guest       their own guest-visible messages and events, and their
--               requests through public.guest_requests(); nothing else
--   (no role)   nothing: an anonymous session before our server upgrades it
-- anon reads nothing. RLS is on for every table.

-- Values ---------------------------------------------------------------------

create type case_status as enum ('needs_you', 'in_progress', 'waiting_on_guest', 'resolved');
-- urgent: at once · high: within 2 hours · medium: the same working day · low: within 24 hours
create type urgency as enum ('urgent', 'high', 'medium', 'low');
-- Why the agent handed a case to a person.
create type needs_you_reason as enum ('guest_asked', 'agent_unsure', 'rule', 'unverified_contact');

create type job_kind as enum ('repair', 'check', 'cleaning', 'bring_item');
create type job_scope as enum ('reservation', 'unit', 'multi_unit');
-- Overdue is not stored: it is due_at in the past on a job that is not done.
create type job_status as enum ('to_do', 'in_progress', 'waiting', 'done');
-- What a waiting job waits for.
create type job_waiting_for as enum ('decision', 'owner_consent', 'parts', 'building_management');
-- Where the colleague holding the job is on their visit, one tap at a time.
create type job_stage as enum ('accepted', 'en_route', 'on_site', 'in_progress', 'done');
-- The owner's consent in writing, for repairs over budget or changes to the unit.
create type owner_consent as enum ('asked', 'given', 'refused');
-- The outcome on a job report.
create type job_outcome as enum ('fixed_on_site', 'needs_technician', 'needs_owner_ok', 'needs_move');

-- Who wrote or did something. A partner is an outside company (technician,
-- cleaning partner) without an account; their calls and emails come in as events.
create type actor_kind as enum ('guest', 'agent', 'colleague', 'partner', 'system');
create type visibility as enum ('guest', 'internal');
create type message_channel as enum ('chat', 'voice', 'phone', 'sms', 'email');
-- open: waiting for a colleague · sent: a colleague sent it (maybe edited) · dismissed
create type draft_status as enum ('open', 'sent', 'dismissed');

create type rule_category as enum ('access', 'building', 'cleaning', 'compensation', 'move', 'repair', 'stay');
create type rule_status as enum ('active', 'draft', 'waiting_for_approval');
create type rule_source as enum ('written', 'learned');

create type notification_channel as enum ('sms', 'email');
create type notification_status as enum ('pending', 'sent', 'failed');

-- Helpers, outside the API's schemas -----------------------------------------

create schema private;
-- Functions here are callable only by the roles granted below.
alter default privileges in schema private revoke execute on functions from public;

create function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end
$$;

create function private.forbid_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception '% is append-only: % is not allowed', tg_table_name, tg_op;
end
$$;

-- Raises unless person_id is null or a row in people of one of the given types.
create function private.require_person(person_id text, types text[], col text) returns void
language plpgsql stable set search_path = '' as $$
begin
  if person_id is not null and not exists (
    select 1 from public.people p where p.id = person_id and p.type = any (types)
  ) then
    raise exception '% must be a person of type %, got %', col, types, person_id
      using errcode = 'check_violation';
  end if;
end
$$;

-- The playbook ----------------------------------------------------------------

create table rules (
  id             uuid primary key default gen_random_uuid(),
  category       rule_category not null,
  title          text not null,
  applies_when   text not null, -- "when"
  agent_does     text not null, -- one step per line
  tell_guest     text,
  hand_to_person text,          -- when the agent stops and hands the case to a person
  status         rule_status not null default 'draft',
  source         rule_source not null default 'written',
  times_used     integer not null default 0 check (times_used >= 0),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint rules_only_learned_wait check (status <> 'waiting_for_approval' or source = 'learned')
);

-- Cases: one guest problem, from the first message until it is done ----------

create sequence case_number_seq as integer start with 2040;

create table cases (
  id                      text primary key default ('C-' || nextval('case_number_seq')) check (id ~ '^C-[0-9]+$'),
  reservation_resource_id text references reservations (resource_id), -- null: an unverified contact (later)
  title                   text not null,                -- for colleagues
  guest_title             text,                         -- the request as the guest sees it
  status                  case_status not null default 'in_progress',
  urgency                 urgency not null,
  rule_id                 uuid references rules (id),   -- the rule the agent works by now
  needs_you_reason        needs_you_reason,             -- set exactly while status is needs_you
  handover_note           text,                         -- what the agent tried, opened, and why it stopped
  taken_over_by_id        text references people (id),  -- who talks to the guest; null: the agent
  taken_over_at           timestamptz,
  guest_confirmed_at      timestamptz,                  -- the guest said the fix works
  resolved_at             timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  unique (id, reservation_resource_id), -- lets messages check they share the case's reservation
  constraint cases_needs_you_reason check ((status = 'needs_you') = (needs_you_reason is not null)),
  constraint cases_needs_you_note check (status <> 'needs_you' or handover_note is not null),
  constraint cases_needs_you_not_taken check (status <> 'needs_you' or taken_over_by_id is null),
  constraint cases_taken_over_at check ((taken_over_by_id is null) = (taken_over_at is null)),
  constraint cases_resolved_at check ((status = 'resolved') = (resolved_at is not null))
);
alter sequence case_number_seq owned by cases.id;
create index on cases (reservation_resource_id);
create index on cases (status) where status <> 'resolved';

-- Jobs: one piece of work for one team ---------------------------------------
--
-- Handed to a team (Property Management Berlin), held by a colleague in it, and
-- maybe dispatched to an outside company that does the work. A decision job
-- waits with the options the agent prepared, as a JSON array:
--   [{"id": "today", "label": "Book today, weekend surcharge",
--     "cost_eur": 180, "when": "2026-11-28T16:00:00+01:00", "needs_owner_consent": false}, …]

create sequence job_number_seq as integer start with 5120;

create table jobs (
  id                      text primary key default ('J-' || nextval('job_number_seq')) check (id ~ '^J-[0-9]+$'),
  kind                    job_kind not null,
  title                   text not null,
  details                 text,
  -- What the job covers: exactly the one column that matches its scope.
  scope                   job_scope not null,
  reservation_resource_id text references reservations (resource_id),
  unit_resource_id        text references units (resource_id),
  property_resource_id    text references properties (resource_id) -- multi-unit: a building, or a whole property
                            check (property_resource_id ~ '^(bld|prp)-'),
  -- Who
  handed_to_id            text not null references people (id), -- a team
  held_by_id              text references people (id),          -- a colleague; null: not taken yet
  dispatched_to_id        text references people (id),          -- the outside company doing the work
  follows_job_id          text references jobs (id),            -- the job whose report created this one
  -- When
  urgency                 urgency not null,
  due_at                  timestamptz not null,
  planned_for             timestamptz,                          -- when the holder plans to go
  booked_for              timestamptz,                          -- when the outside company is expected
  -- Where it stands
  status                  job_status not null default 'to_do',
  waiting_for             job_waiting_for,                      -- set exactly while status is waiting
  stage                   job_stage,                            -- null until the holder accepts it
  -- Decision
  decision_options        jsonb,
  decision                text,                                 -- the chosen option's id
  decided_by_id           text references people (id),
  decided_at              timestamptz,
  -- Owner's consent; null: not needed
  owner_consent           owner_consent,
  owner_consent_at        timestamptz,
  -- Report and check
  outcome                 job_outcome,
  report                  text,
  reported_at             timestamptz,
  checked_by_id           text references people (id),          -- Property Management checked the work
  checked_at              timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint jobs_scope_target check (
    num_nonnulls(reservation_resource_id, unit_resource_id, property_resource_id) = 1
    and case scope
      when 'reservation' then reservation_resource_id is not null
      when 'unit'        then unit_resource_id is not null
      when 'multi_unit'  then property_resource_id is not null
    end
  ),
  constraint jobs_not_follow_self check (follows_job_id <> id),
  constraint jobs_booked_dispatched check (booked_for is null or dispatched_to_id is not null),
  constraint jobs_waiting_for check ((status = 'waiting') = (waiting_for is not null)),
  constraint jobs_stage_held check (stage is null or held_by_id is not null),
  constraint jobs_stage_done check (stage is null or (stage = 'done') = (status = 'done')),
  constraint jobs_decision_options check (
    decision_options is null
    or (jsonb_typeof(decision_options) = 'array' and jsonb_array_length(decision_options) > 0)
  ),
  constraint jobs_waiting_decision check (
    waiting_for is distinct from 'decision' or (decision_options is not null and decision is null)
  ),
  constraint jobs_decided check (
    (decision is null) = (decided_at is null)
    and (decision is null) = (decided_by_id is null)
    and (decision is null or decision_options @> jsonb_build_array(jsonb_build_object('id', decision)))
  ),
  constraint jobs_owner_consent check (
    (owner_consent is null) = (owner_consent_at is null)
    and (waiting_for is distinct from 'owner_consent' or owner_consent = 'asked')
  ),
  constraint jobs_reported check (
    (outcome is null) = (reported_at is null) and (report is null or outcome is not null)
  ),
  constraint jobs_checked check ((checked_at is null) = (checked_by_id is null)),
  -- A job an outside company did is done only once Property Management checked it.
  constraint jobs_done_checked check (status <> 'done' or dispatched_to_id is null or checked_at is not null)
);
alter sequence job_number_seq owned by jobs.id;
create index on jobs (handed_to_id, status);
create index on jobs (held_by_id) where held_by_id is not null;
create index on jobs (dispatched_to_id) where dispatched_to_id is not null;
create index on jobs (follows_job_id) where follows_job_id is not null;
create index on jobs (reservation_resource_id) where reservation_resource_id is not null;
create index on jobs (unit_resource_id) where unit_resource_id is not null;
create index on jobs (property_resource_id) where property_resource_id is not null;

-- A case can have several jobs, and one job can serve several cases.
create table case_jobs (
  case_id    text not null references cases (id) on delete cascade,
  job_id     text not null references jobs (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (case_id, job_id)
);
create index on case_jobs (job_id);

-- Colleagues the holder asked to join a job. Hand-offs themselves are events.
create table job_members (
  job_id     text not null references jobs (id) on delete cascade,
  person_id  text not null references people (id),
  created_at timestamptz not null default now(),
  primary key (job_id, person_id)
);
create index on job_members (person_id);

-- Each person column points at the right kind of person.
create function private.check_job_people() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'jobs' then
    perform private.require_person(new.handed_to_id, '{Team}', 'handed_to_id');
    perform private.require_person(new.held_by_id, '{Employee}', 'held_by_id');
    perform private.require_person(new.dispatched_to_id, '{Technician,Team,Cleaner}', 'dispatched_to_id');
    perform private.require_person(new.decided_by_id, '{Employee}', 'decided_by_id');
    perform private.require_person(new.checked_by_id, '{Employee}', 'checked_by_id');
  else
    perform private.require_person(new.person_id, '{Employee}', 'person_id');
  end if;
  return new;
end
$$;
create trigger check_people before insert or update on jobs
  for each row execute function private.check_job_people();
create trigger check_people before insert or update on job_members
  for each row execute function private.check_job_people();

-- Messages: the guest's thread with the agent and colleagues ------------------
--
-- An agent draft is an internal agent message with draft_status 'open'. The
-- colleague's reply is a new message pointing at it with draft_id, so both the
-- draft and what was really sent stay on record.

create table messages (
  id                      uuid primary key default gen_random_uuid(),
  reservation_resource_id text not null references reservations (resource_id),
  case_id                 text,
  author_kind             actor_kind not null check (author_kind <> 'partner'),
  author_person_id        text references people (id), -- colleagues only
  author_name             text,                        -- as the guest sees it, e.g. 'Aylin'; guests cannot read people
  channel                 message_channel not null default 'chat',
  visibility              visibility not null default 'internal',
  body                    text not null,
  draft_status            draft_status,                -- agent drafts only
  draft_id                uuid references messages (id),
  created_at              timestamptz not null default now(),
  foreign key (case_id, reservation_resource_id) references cases (id, reservation_resource_id),
  constraint messages_colleague_person check ((author_kind = 'colleague') = (author_person_id is not null)),
  constraint messages_guest_visible check (author_kind <> 'guest' or visibility = 'guest'),
  constraint messages_draft_internal check (draft_status is null or (author_kind = 'agent' and visibility = 'internal')),
  constraint messages_not_draft_of_draft check (draft_id is null or draft_status is null)
);
create index on messages (reservation_resource_id, created_at);
create index on messages (case_id) where case_id is not null;

-- Events: the timeline of cases and jobs. Append-only. -------------------------
--
-- An event on a case is for that case's guest. An event on a job alone reaches
-- the guests of every case the job serves. Guests read a guest-visible event
-- whole, so on those rows the summary is the guest line and there is no why,
-- data or rule: record the internal detail as a separate internal event.

create table events (
  id              bigint generated always as identity primary key,
  case_id         text references cases (id),
  job_id          text references jobs (id),
  kind            text not null check (kind ~ '^[a-z]+(_[a-z]+)*$'), -- e.g. job_stage_changed
  summary         text not null,                 -- what happened, for colleagues
  why             text,
  actor_kind      actor_kind not null,           -- who or what did it
  actor_person_id text references people (id),   -- colleagues and partners
  rule_id         uuid references rules (id),    -- the rule the agent followed
  visibility      visibility not null default 'internal',
  guest_line      text,                          -- the line on the guest's request status
  data            jsonb not null default '{}',
  occurred_at     timestamptz not null default now(),
  constraint events_case_or_job check (num_nonnulls(case_id, job_id) >= 1),
  constraint events_actor_person check ((actor_kind in ('colleague', 'partner')) = (actor_person_id is not null)),
  constraint events_guest_safe check (
    visibility = 'internal'
    or (guest_line is not null and summary = guest_line and why is null and rule_id is null and data = '{}')
  )
);
create index on events (case_id, occurred_at) where case_id is not null;
create index on events (job_id, occurred_at) where job_id is not null;

create trigger events_append_only before update or delete on events
  for each row execute function private.forbid_change();
create trigger events_no_truncate before truncate on events
  for each statement execute function private.forbid_change();

-- Notifications: SMS and emails to send ---------------------------------------
--
-- Casework writes rows here inside its transaction, so nothing is sent for a
-- change that rolled back. The dispatch worker claims pending rows with
-- `for update skip locked`, sends them and marks them sent; on failure it bumps
-- attempts and gives up as 'failed' after a few. dedupe_key makes queuing the
-- same alert twice a no-op (insert … on conflict do nothing).

create table notifications (
  id           uuid primary key default gen_random_uuid(),
  channel      notification_channel not null,
  to_address   text not null,                  -- E.164 phone for sms, email address for email
  to_person_id text references people (id),
  case_id      text references cases (id),
  job_id       text references jobs (id),
  subject      text,                           -- email only
  body         text not null,
  dedupe_key   text unique,                    -- e.g. 'job:J-5121:urgent_on_call'
  status       notification_status not null default 'pending',
  attempts     integer not null default 0 check (attempts >= 0),
  last_error   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  sent_at      timestamptz,
  constraint notifications_sent_at check ((status = 'sent') = (sent_at is not null)),
  constraint notifications_subject check (subject is null or channel = 'email'),
  constraint notifications_sms_to check (channel <> 'sms' or to_address ~ '^\+[1-9][0-9]{6,14}$')
);
create index on notifications (created_at) where status = 'pending';

create trigger touch_updated_at before update on rules         for each row execute function private.touch_updated_at();
create trigger touch_updated_at before update on cases         for each row execute function private.touch_updated_at();
create trigger touch_updated_at before update on jobs          for each row execute function private.touch_updated_at();
create trigger touch_updated_at before update on notifications for each row execute function private.touch_updated_at();

-- Who is asking ------------------------------------------------------------------

create function private.app_role() returns text
language sql stable set search_path = '' as $$
  select auth.jwt() -> 'app_metadata' ->> 'role'
$$;

create function private.is_admin() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(private.app_role() = 'admin', false)
$$;

create function private.is_staff() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(private.app_role() in ('admin', 'management'), false)
$$;

-- The signed-in guest's reservation; null for anyone who is not a guest.
create function private.guest_reservation_id() returns text
language sql stable set search_path = '' as $$
  select case when private.app_role() = 'guest' then auth.jwt() -> 'app_metadata' ->> 'reservation_id' end
$$;

-- Security definer: guests cannot read cases or their links to jobs themselves.
create function private.guest_case_ids() returns setof text
language sql stable security definer set search_path = '' as $$
  select c.id from public.cases c
  where c.reservation_resource_id = private.guest_reservation_id()
$$;

create function private.guest_job_ids() returns setof text
language sql stable security definer set search_path = '' as $$
  select cj.job_id from public.case_jobs cj
  join public.cases c on c.id = cj.case_id
  where c.reservation_resource_id = private.guest_reservation_id()
$$;

-- Security definer, so the policies on jobs, cases and events can use them
-- without going through each other's policies.
-- The jobs a management colleague sees: handed to their team, held by them, or
-- one they were asked to join. Empty for anyone who is not management.
create function private.management_job_ids() returns setof text
language sql stable security definer set search_path = '' as $$
  with me as (
    select auth.jwt() -> 'app_metadata' ->> 'person_id' as person_id,
           auth.jwt() -> 'app_metadata' ->> 'team_id'   as team_id
    where private.app_role() = 'management'
  )
  select j.id from public.jobs j, me
  where j.handed_to_id = me.team_id or j.held_by_id = me.person_id
  union
  select m.job_id from public.job_members m, me
  where m.person_id = me.person_id
$$;

create function private.management_case_ids() returns setof text
language sql stable security definer set search_path = '' as $$
  select cj.case_id from public.case_jobs cj
  where cj.job_id in (select private.management_job_ids())
$$;

grant usage on schema private to authenticated, service_role;
grant execute on all functions in schema private to authenticated, service_role;

-- The guest's requests, without the colleagues' fields (title, rule, handover
-- note, who took over). Request status updates arrive live as guest-visible events.
create function public.guest_requests()
returns table (
  id                 text,
  guest_title        text,
  status             case_status,
  created_at         timestamptz,
  guest_confirmed_at timestamptz,
  resolved_at        timestamptz
)
language sql stable security definer set search_path = '' as $$
  select c.id, c.guest_title, c.status, c.created_at, c.guest_confirmed_at, c.resolved_at
  from public.cases c
  where c.reservation_resource_id = private.guest_reservation_id()
  order by c.created_at desc
$$;
revoke execute on function public.guest_requests() from public, anon;
grant execute on function public.guest_requests() to authenticated;

-- Access token hook ---------------------------------------------------------------
--
-- Runs at every sign-in and token refresh (see [auth.hook.custom_access_token]
-- in config.toml) and decides the role in app_metadata:
--   anonymous session  keeps role 'guest' and reservation_id when our server
--                      set them after checking booking code and last name;
--                      otherwise no role
--   staff              found in people by a confirmed email: their team gives
--                      the role, plus person_id and team_id
--                      Guest Communication, Guest Experience  → admin
--                      Property Management (Berlin, Vienna)   → management
--   anyone else        no role
-- Security definer: auth's own role reads people and auth.users through it.

create function private.custom_access_token_hook(event jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  meta      jsonb := coalesce(event -> 'claims' -> 'app_metadata', '{}')
                       - 'role' - 'person_id' - 'team_id' - 'reservation_id';
  old_meta  jsonb := coalesce(event -> 'claims' -> 'app_metadata', '{}');
  anonymous boolean := coalesce((event -> 'claims' ->> 'is_anonymous')::boolean, false);
  email     text;
  staff     record;
begin
  if anonymous then
    if old_meta ->> 'role' = 'guest' and old_meta ? 'reservation_id' then
      meta := meta || jsonb_build_object('role', 'guest', 'reservation_id', old_meta ->> 'reservation_id');
    end if;
  else
    select lower(u.email) into email
    from auth.users u
    where u.id = (event ->> 'user_id')::uuid and u.email_confirmed_at is not null;

    select e.id as person_id, t.id as team_id, t.name as team_name into staff
    from public.people e
    join public.people t on t.id = e.parent_id and t.type = 'Team'
    where email is not null
      and e.type = 'Employee' and e.status = 'active'
      and exists (
        select 1 from jsonb_array_elements(coalesce(e.doc -> 'contacts', '[]')) c
        where c ->> 'type' = 'email' and lower(c ->> 'value') = email
      )
    limit 1;

    if staff.team_name in ('guest_comm_de_at', 'guest_experience') then
      meta := meta || jsonb_build_object('role', 'admin', 'person_id', staff.person_id, 'team_id', staff.team_id);
    elsif staff.team_name in ('property_management_de', 'property_management_at') then
      meta := meta || jsonb_build_object('role', 'management', 'person_id', staff.person_id, 'team_id', staff.team_id);
    end if;
  end if;

  return jsonb_set(event, '{claims,app_metadata}', meta);
end
$$;
grant usage on schema private to supabase_auth_admin;
grant execute on function private.custom_access_token_hook(jsonb) to supabase_auth_admin;
revoke execute on function private.custom_access_token_hook(jsonb) from authenticated, service_role;

-- Row-level security ----------------------------------------------------------

alter table rules         enable row level security;
alter table cases         enable row level security;
alter table jobs          enable row level security;
alter table case_jobs     enable row level security;
alter table job_members   enable row level security;
alter table messages      enable row level security;
alter table events        enable row level security;
alter table notifications enable row level security; -- no policies: server only

create policy "staff reads" on rules for select to authenticated using ((select private.is_staff()));

create policy "admin reads all, management reads its jobs" on jobs for select to authenticated using (
  (select private.is_admin())
  or id in (select private.management_job_ids())
);

create policy "admin reads all, management reads its jobs" on case_jobs for select to authenticated using (
  (select private.is_admin())
  or job_id in (select private.management_job_ids())
);

create policy "admin reads all, management reads its jobs" on job_members for select to authenticated using (
  (select private.is_admin())
  or job_id in (select private.management_job_ids())
);

-- Guests read their requests through public.guest_requests() instead.
create policy "admin reads all, management reads its jobs' cases" on cases for select to authenticated using (
  (select private.is_admin())
  or id in (select private.management_case_ids())
);

create policy "admin reads all, guest reads own guest-visible" on messages for select to authenticated using (
  (select private.is_admin())
  or (visibility = 'guest' and reservation_resource_id = (select private.guest_reservation_id()))
);

create policy "admin, management its jobs and cases, guest own guest-visible" on events
for select to authenticated using (
  (select private.is_admin())
  or job_id in (select private.management_job_ids())
  or case_id in (select private.management_case_ids())
  or (visibility = 'guest' and (
    case_id in (select private.guest_case_ids())
    or (case_id is null and job_id in (select private.guest_job_ids()))
  ))
);

-- Arbio's tables: staff. Their doc holds internal notes and door codes.
-- Guest conversations are admin only: management never reads the guest's messages.
create policy "staff reads" on properties           for select to authenticated using ((select private.is_staff()));
create policy "staff reads" on units                for select to authenticated using ((select private.is_staff()));
create policy "staff reads" on people               for select to authenticated using ((select private.is_staff()));
create policy "staff reads" on reservations         for select to authenticated using ((select private.is_staff()));
create policy "admin reads" on conversations        for select to authenticated using ((select private.is_admin()));
create policy "staff reads" on cleaning_and_repairs for select to authenticated using ((select private.is_staff()));
create policy "staff reads" on smart_locks          for select to authenticated using ((select private.is_staff()));
create policy "staff reads" on access_codes         for select to authenticated using ((select private.is_staff()));
create policy "staff reads" on knowledge            for select to authenticated using ((select private.is_staff()));
create policy "staff reads" on emails               for select to authenticated using ((select private.is_staff()));

-- Grants ------------------------------------------------------------------------
--
-- New tables give anon and authenticated truncate, references and trigger by
-- default. Take everything away, then give authenticated read only: the
-- policies above decide which rows.

revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

grant select on
  rules, cases, jobs, case_jobs, job_members, messages, events,
  properties, units, people, reservations, conversations,
  cleaning_and_repairs, smart_locks, access_codes, knowledge, emails
to authenticated;

grant select, insert, update, delete on rules, cases, jobs, case_jobs, job_members, messages to service_role;
grant select, insert, update on notifications to service_role;
grant select, insert on events to service_role; -- append-only
revoke update, delete, truncate on events from service_role;
grant usage on sequence case_number_seq, job_number_seq to service_role;

-- Live updates for the screens; each subscriber gets only the rows it may read.
alter publication supabase_realtime add table cases, jobs, job_members, messages, events;
