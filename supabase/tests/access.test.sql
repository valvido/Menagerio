-- Who reads what, the job invariants and the access token hook.
-- Run with `npx supabase test db` against the local stack after `npm run db:reset`
-- (needs data/ loaded: it uses Arbio's people, units and reservations).
-- Mirrors "What each role reads" in jury-technical-documentation/data-and-security.md.

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(62);

-- Fixtures ------------------------------------------------------------------------
-- Guest A: rsv-198d6c3f0eda (Daniel, Lindenhof Studio 11). Guest B: another reservation.
-- Property Management Berlin 9b16942684b928b98f33f5f4 (Sophie ee1603d1d91df0af67ac0065),
-- Vienna e309a2241b05cd22a6e76725 (Katharina 0f4b0b0bd3d1d4ea1f71edbf).

create temporary table fx as
select 'rsv-198d6c3f0eda'::text as rsv_a,
       (select resource_id from reservations where resource_id <> 'rsv-198d6c3f0eda' order by resource_id limit 1) as rsv_b,
       (select unit_resource_id from reservations where resource_id = 'rsv-198d6c3f0eda') as unit_a;
grant select on fx to authenticated;

insert into cases (id, reservation_resource_id, title, guest_title, urgency)
select 'C-1', rsv_a, 'Guest threatens a bad review', 'Your apartment door', 'urgent'::urgency from fx
union all
select 'C-2', rsv_b, 'Wifi down', 'Wifi', 'medium'::urgency from fx;

insert into jobs (id, kind, title, scope, unit_resource_id, handed_to_id, urgency, due_at)
select 'J-1', 'repair'::job_kind, 'Change lock batteries', 'unit'::job_scope, unit_a, '9b16942684b928b98f33f5f4', 'urgent'::urgency, now() from fx
union all
select 'J-2', 'repair'::job_kind, 'Router', 'unit'::job_scope, unit_a, 'e309a2241b05cd22a6e76725', 'medium'::urgency, now() from fx
union all
select 'J-3', 'check'::job_kind, 'Smoke detector', 'unit'::job_scope, unit_a, 'e309a2241b05cd22a6e76725', 'high'::urgency, now() from fx;

insert into case_jobs values ('C-1', 'J-1'), ('C-2', 'J-2');
insert into job_members (job_id, person_id) values ('J-3', 'ee1603d1d91df0af67ac0065');

insert into events (case_id, job_id, kind, summary, actor_kind, visibility, guest_line) values
  ('C-1', null,  'case_opened',  'We are on it',             'agent', 'guest',    'We are on it'),
  ('C-1', null,  'note',         'Owner refuses to pay',      'agent', 'internal', null),
  (null,  'J-1', 'job_booked',   'Batteries changed tomorrow','agent', 'guest',    'Batteries changed tomorrow'),
  ('C-2', null,  'case_opened',  'Looking into it',           'agent', 'guest',    'Looking into it');

insert into messages (reservation_resource_id, case_id, author_kind, visibility, body)
select rsv_a, 'C-1', 'guest'::actor_kind, 'guest'::visibility, 'The door does not open' from fx
union all
select rsv_a, 'C-1', 'agent'::actor_kind, 'internal'::visibility, 'Draft: offer 20 EUR' from fx;

insert into notifications (channel, to_address, body, job_id)
values ('sms', '+4917139200530', 'Urgent job J-1', 'J-1');
-- The emails the agent sends (package 31): admins read them, nobody else.
insert into notifications (channel, to_address, subject, body, job_id)
values ('email', 'dispo@cleancrew.example', 'Job J-1', 'Please bring towels', 'J-1');

create function pg_temp.as_user(claims jsonb) returns void language sql as $$
  select set_config('request.jwt.claims', claims::text, true);
$$;

-- Guest A ------------------------------------------------------------------------

select pg_temp.as_user(jsonb_build_object('role', 'authenticated',
  'app_metadata', jsonb_build_object('role', 'guest', 'reservation_id', 'rsv-198d6c3f0eda')));
set local role authenticated;

select is((select count(*) from cases)::int, 0, 'guest: no direct read of cases');
select results_eq($$select id from guest_requests()$$, $$values ('C-1'::text)$$, 'guest: guest_requests() returns own case');
select is((select guest_title from guest_requests()), 'Your apartment door', 'guest: sees the guest title');
select is((select count(*) from messages)::int, 1, 'guest: only own guest-visible messages');
select is((select count(*) from events)::int, 2, 'guest: own case event and the job event, nothing internal');
select is((select count(*) from events where visibility = 'internal')::int, 0, 'guest: no internal events');
select is((select count(*) from jobs)::int, 0, 'guest: no jobs');
select is((select count(*) from case_jobs)::int, 0, 'guest: no case_jobs');
select is((select count(*) from rules)::int, 0, 'guest: no rules');
select is((select count(*) from people)::int, 0, 'guest: no people');
select is((select count(*) from reservations)::int, 0, 'guest: no reservations');
select is((select count(*) from access_codes)::int, 0, 'guest: no access codes');
select is((select count(*) from notifications)::int, 0, 'guest: no notifications, not even an email');

-- Anonymous session, before the server upgrades it ---------------------------------

reset role;
select pg_temp.as_user('{"role": "authenticated", "is_anonymous": true}');
set local role authenticated;

select is((select count(*) from guest_requests())::int, 0, 'no role: no requests');
select is((select count(*) from events)::int, 0, 'no role: no events');
select is((select count(*) from messages)::int, 0, 'no role: no messages');
select is((select count(*) from units)::int, 0, 'no role: no units');

-- Management: Sophie, Berlin ------------------------------------------------------

reset role;
select pg_temp.as_user(jsonb_build_object('role', 'authenticated', 'app_metadata', jsonb_build_object(
  'role', 'management', 'person_id', 'ee1603d1d91df0af67ac0065', 'team_id', '9b16942684b928b98f33f5f4')));
set local role authenticated;

select results_eq($$select id from jobs order by id$$, $$values ('J-1'::text), ('J-3')$$,
  'management Berlin: own team''s job and the job she was asked to join');
select results_eq($$select id from cases$$, $$values ('C-1'::text)$$, 'management Berlin: the case of her job');
select is((select count(*) from events)::int, 3, 'management Berlin: events of her case and job, internal too');
select is((select count(*) from messages)::int, 0, 'management: never the guest''s messages');
select is((select count(*) from conversations)::int, 0, 'management: no guest conversations');
select is((select count(*) from rules)::int, 18, 'management: reads the playbook');
select ok((select count(*) from access_codes) > 0, 'management: reads access codes');
select ok((select count(*) from people) > 0, 'management: reads people');
select is((select count(*) from job_members)::int, 1, 'management Berlin: members of her jobs');
select is((select count(*) from notifications)::int, 0, 'management: no notifications, some emails go to guests');

-- Management: Katharina, Vienna ---------------------------------------------------

reset role;
select pg_temp.as_user(jsonb_build_object('role', 'authenticated', 'app_metadata', jsonb_build_object(
  'role', 'management', 'person_id', '0f4b0b0bd3d1d4ea1f71edbf', 'team_id', 'e309a2241b05cd22a6e76725')));
set local role authenticated;

select results_eq($$select id from jobs order by id$$, $$values ('J-2'::text), ('J-3')$$, 'management Vienna: only Vienna''s jobs');
select results_eq($$select id from cases$$, $$values ('C-2'::text)$$, 'management Vienna: only Vienna''s cases');

-- Admin ----------------------------------------------------------------------------

reset role;
select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "admin"}}');
set local role authenticated;

select is((select count(*) from cases)::int, 2, 'admin: every case');
select is((select count(*) from jobs)::int, 3, 'admin: every job');
select is((select count(*) from messages)::int, 2, 'admin: every message, drafts too');
select ok((select count(*) from conversations) > 0, 'admin: guest conversations');
select is((select count(*) from notifications where channel = 'email')::int, 1, 'admin: the emails sent');
select is((select count(*) from notifications where channel = 'sms')::int, 0, 'admin: no texts, they carry phone numbers');
select throws_ok($$insert into rules (category, title, applies_when, agent_does) values ('stay', 't', 'w', 'd')$$,
  '42501', null, 'admin: reads only, the server writes');

-- anon ------------------------------------------------------------------------------

reset role;
set local role anon;
select throws_ok($$select * from cases$$, '42501', null, 'anon: no access');
reset role;

-- Job invariants ---------------------------------------------------------------------

select throws_ok($$update jobs set stage = 'done' where id = 'J-1'$$, '23514', null,
  'job: a stage needs someone holding the job');
select throws_ok($$update jobs set held_by_id = 'ee1603d1d91df0af67ac0065', stage = 'done' where id = 'J-1'$$, '23514', null,
  'job: stage done only with status done');
select throws_ok($$update jobs set handed_to_id = 'ee1603d1d91df0af67ac0065' where id = 'J-1'$$, '23514', null,
  'job: handed to a team, not a person');
select throws_ok($$update jobs set dispatched_to_id = '' || (select id from people where name = 'Haustechnik Kowalczyk'), status = 'done' where id = 'J-1'$$,
  '23514', null, 'job: a dispatched job is done only once checked');
select throws_ok($$update jobs set status = 'waiting' where id = 'J-1'$$, '23514', null,
  'job: waiting needs a reason');
select throws_ok($$update jobs set decision_options = '[{"id": "today"}, {"id": "monday"}]', decision = 'tomorrow',
  decided_by_id = 'ee1603d1d91df0af67ac0065', decided_at = now() where id = 'J-1'$$, '23514', null,
  'job: the decision is one of the options');
select lives_ok($$update jobs set status = 'waiting', waiting_for = 'decision',
  decision_options = '[{"id": "today"}, {"id": "monday"}]' where id = 'J-1'$$, 'job: a decision job waits with its options');

-- Events ----------------------------------------------------------------------------------

select throws_ok($$insert into events (case_id, kind, summary, why, actor_kind, visibility, guest_line)
  values ('C-1', 'note', 'On it', 'internal reason', 'agent', 'guest', 'On it')$$, '23514', null,
  'event: a guest-visible event carries nothing internal');
select throws_ok($$update events set summary = 'x'$$, 'P0001', null, 'event: append-only');

-- Access token hook --------------------------------------------------------------------------

select is(
  private.custom_access_token_hook(jsonb_build_object('user_id', '5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a06',
    'claims', jsonb_build_object('app_metadata', '{}'::jsonb))) -> 'claims' -> 'app_metadata',
  jsonb_build_object('role', 'management', 'person_id', 'ee1603d1d91df0af67ac0065', 'team_id', '9b16942684b928b98f33f5f4'),
  'hook: Property Management colleague gets management');
select is(
  private.custom_access_token_hook(jsonb_build_object('user_id', gen_random_uuid(),
    'claims', jsonb_build_object('is_anonymous', true,
      'app_metadata', '{"role": "guest", "reservation_id": "rsv-198d6c3f0eda"}'::jsonb))) -> 'claims' -> 'app_metadata',
  '{"role": "guest", "reservation_id": "rsv-198d6c3f0eda"}'::jsonb,
  'hook: an upgraded anonymous session stays a guest');
select is(
  private.custom_access_token_hook(jsonb_build_object('user_id', gen_random_uuid(),
    'claims', jsonb_build_object('is_anonymous', true, 'app_metadata', '{"role": "admin"}'::jsonb))) -> 'claims' -> 'app_metadata',
  '{}'::jsonb,
  'hook: an anonymous session never gets a staff role');

-- Handled events: server only ------------------------------------------------------------------

select throws_ok($$insert into handled_events (actor, id, type) values ('system', 'evt 1', 'guest.said')$$, '23514', null,
  'handled event: the id is a plain token');
select throws_ok($$insert into handled_events (actor, id, type) values ('system', 'evt-1', 'guest_said')$$, '23514', null,
  'handled event: the type is an incoming event type, like guest.said');

select pg_temp.as_user('{"role": "service_role"}');
set local role service_role;
select lives_ok($$insert into handled_events (actor, id, type) values ('guest:rsv-198d6c3f0eda', 'evt-1', 'guest.said')$$, 'server: records a handled event');
select throws_ok($$insert into handled_events (actor, id, type) values ('guest:rsv-198d6c3f0eda', 'evt-1', 'guest.said')$$,
  '23505', null, 'server: the same sender''s event id is handled once');
select lives_ok($$insert into handled_events (actor, id, type) values ('guest:rsv-3eeb36b503f1', 'evt-1', 'guest.said')$$,
  'server: another sender reusing the id is not taken for a repeat');
select lives_ok($$update handled_events set outcome = '{"replies": []}' where actor = 'guest:rsv-198d6c3f0eda' and id = 'evt-1'$$, 'server: stores the outcome');
select throws_ok($$delete from handled_events$$, '42501', null, 'server: never forgets a handled event');

reset role;
select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "admin"}}');
set local role authenticated;
select throws_ok($$select * from handled_events$$, '42501', null, 'admin: handled events are server only');
reset role;
select pg_temp.as_user(jsonb_build_object('role', 'authenticated',
  'app_metadata', jsonb_build_object('role', 'guest', 'reservation_id', 'rsv-198d6c3f0eda')));
set local role authenticated;
select throws_ok($$select * from handled_events$$, '42501', null, 'guest: handled events are server only');
reset role;
set local role anon;
select throws_ok($$select * from handled_events$$, '42501', null, 'anon: handled events are server only');
reset role;

-- Default privileges (D5): a table made by a later migration gives the API roles nothing ---------

create table d5_probe (x int);
select ok(not has_table_privilege('anon', 'd5_probe', 'truncate, references, trigger')
  and not has_table_privilege('authenticated', 'd5_probe', 'select, truncate, references, trigger'),
  'new tables give anon and authenticated no rights');

-- Every demo account gets its role from its team --------------------------------------------------

select results_eq($$
  select u.email::text,
         private.custom_access_token_hook(jsonb_build_object('user_id', u.id,
           'claims', jsonb_build_object('app_metadata', '{}'::jsonb))) -> 'claims' -> 'app_metadata' ->> 'role'
  from auth.users u where u.id::text like '5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a%' order by u.email$$,
  $$values ('aylin.demir@arbio.example'::text, 'admin'::text), ('felix.brandt@arbio.example', 'central_ops'),
           ('jonas.albrecht@arbio.example', 'management'), ('katharina.gruber@arbio.example', 'management'),
           ('kontakt@lindenhof-grundbesitz.example', 'owner'), ('lena.hartmann@arbio.example', 'admin'),
           ('marek.nowak@arbio.example', 'admin'), ('nadia.rossi@arbio.example', 'finops'),
           ('priya.menon@arbio.example', 'admin'), ('sophie.wendt@arbio.example', 'management')$$,
  'hook: each of the 10 demo accounts gets its role from its team, or as an owner');
select is(
  private.custom_access_token_hook(jsonb_build_object('user_id', '5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a06',
    'claims', jsonb_build_object('app_metadata', '{"role": "admin", "reservation_id": "rsv-198d6c3f0eda"}'::jsonb)))
    -> 'claims' -> 'app_metadata',
  jsonb_build_object('role', 'management', 'person_id', 'ee1603d1d91df0af67ac0065', 'team_id', '9b16942684b928b98f33f5f4'),
  'hook: a staff token never keeps a role or reservation it brought along');

select * from finish();
rollback;
