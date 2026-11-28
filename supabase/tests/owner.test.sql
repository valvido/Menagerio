-- The Owner app: what a flat's owner reads through owner_requests(),
-- owner_updates(), owner_month() and owner_profile(), and that they see nothing
-- of another owner's flats. Run with `npm run test:db` after `npm run db:reset`
-- (needs data/ loaded: Arbio's people, properties, units, reservations and
-- maintenance plan).

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(31);

create function pg_temp.as_user(claims jsonb) returns void language sql as $$
  select set_config('request.jwt.claims', claims::text, true);
$$;

-- Fixtures ----------------------------------------------------------------------------
-- Frau Weiß (Lindenhof Grundbesitz) owns Loft 31; Mehmet Aksoy owns the Kanalblick flats.

insert into cases (id, reservation_resource_id, title, guest_title, urgency)
values ('C-1', 'rsv-3eeb36b503f1', 'No heating in Loft 31', 'Heating', 'urgent');

-- The boiler in Loft 31, asked of the owner (on the stay, so the flat comes from the reservation).
insert into jobs (id, kind, title, details, scope, reservation_resource_id, handed_to_id, dispatched_to_id, urgency, due_at,
                  status, waiting_for, decision_options, owner_consent, owner_consent_at, created_at)
values ('J-1', 'repair', 'Gas boiler, Lindenhof Loft 31', 'F.28 · ignition electrode', 'reservation', 'rsv-3eeb36b503f1',
        '9b16942684b928b98f33f5f4', 'b70fe5232d0d2703da973a5d', 'urgent', now(), 'waiting', 'owner_consent',
        '[{"id": "monday", "label": "Repair Monday 08:00", "costEur": 240, "needsOwnerConsent": false},
          {"id": "replace", "label": "Replace the boiler", "costEur": 4200, "needsOwnerConsent": true}]',
        'asked', now(), '2026-11-28 11:00+01');
insert into case_jobs (case_id, job_id) values ('C-1', 'J-1');

-- A consent request on Mehmet Aksoy's flat.
insert into jobs (id, kind, title, scope, unit_resource_id, handed_to_id, urgency, due_at, status, waiting_for,
                  decision_options, owner_consent, owner_consent_at, created_at)
values ('J-2', 'repair', 'Kanalblick window', 'unit', 'unt-01c572fed84c', '9b16942684b928b98f33f5f4', 'medium', now(),
        'waiting', 'owner_consent', '[{"id": "fix", "label": "New window", "needsOwnerConsent": true}]', 'asked', now(), '2026-11-20 10:00+01');

-- For information: a check in Loft 31's back building, a cleaning in Studio 11, one in Kanalblick.
insert into jobs (id, kind, title, scope, property_resource_id, handed_to_id, urgency, due_at, outcome, report, reported_at)
values ('J-3', 'check', 'Building heating check', 'multi_unit', 'bld-650cdd7b0c00', '9b16942684b928b98f33f5f4', 'high', now(),
        'fixed_on_site', 'Building boiler fine; the fault is in the flat.', now());
insert into jobs (id, kind, title, scope, unit_resource_id, handed_to_id, urgency, due_at)
values ('J-4', 'cleaning', 'Studio 11 clean', 'unit', 'unt-04d1cfc2733a', '9b16942684b928b98f33f5f4', 'low', now()),
       ('J-5', 'cleaning', 'Kanalblick clean', 'unit', 'unt-467bd4d4d64f', '9b16942684b928b98f33f5f4', 'low', now());

-- An owner on the timeline ----------------------------------------------------------------

select lives_ok($$insert into events (job_id, kind, summary, actor_kind, actor_person_id)
  values ('J-1', 'owner_consent_given', 'Frau Weiß chose in writing', 'owner', '7744564f62565b04b93a2314')$$,
  'events: an owner is an actor, with their person');
select throws_ok($$insert into events (job_id, kind, summary, actor_kind) values ('J-1', 'owner_consent_given', 'x', 'owner')$$,
  '23514', null, 'events: an owner event names the owner');

-- The owner's answer on the job ------------------------------------------------------------

select throws_ok($$update jobs set owner_choice = 'tomorrow', owner_signed_as = 'Frau Weiß' where id = 'J-1'$$,
  '23514', null, 'jobs: the owner chooses one of the job''s options');
select throws_ok($$update jobs set owner_choice = 'monday' where id = 'J-1'$$,
  '23514', null, 'jobs: an owner''s choice is signed');
select throws_ok($$update jobs set owner_call_asked_at = now() where id = 'J-1'$$,
  '23514', null, 'jobs: asking for a call is signed too');

-- Frau Weiß ---------------------------------------------------------------------------------

select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "owner", "person_id": "7744564f62565b04b93a2314"}}');
set local role authenticated;

select results_eq($$select job_id, case_id, flat, technician, open from owner_requests()$$,
  $$values ('J-1'::text, 'C-1'::text, 'Lindenhof Loft 31'::text, 'Haustechnik Kowalczyk'::text, true)$$,
  'owner: her boiler request, with its case, flat and technician; not the other owner''s');
select is((select earlier from owner_requests()),
  '[{"on": "2026-11-11", "what": "Bring an electric heater (boiler shows F.28)"}, {"on": "2026-11-12", "what": "No heating, gas boiler shows F.28"}]'::jsonb,
  'owner: the flat''s earlier repairs, from Arbio''s maintenance plan');
select is((select guests_now - 'until' from owner_requests()), '{"adults": 2, "children": 1, "infants": 0}'::jsonb,
  'owner: who stays now, only how many');
select is((select jsonb_array_length(options) from owner_requests()), 2, 'owner: the options to choose from');
select results_eq($$select job_id, place from owner_updates() order by job_id$$,
  $$values ('J-3'::text, 'Whole building'::text), ('J-4', 'Lindenhof Studio 11')$$,
  'owner: for information, her building''s check and her flat''s job; not consent requests, not other owners''');
select is((select report from owner_updates() where job_id = 'J-3'), 'Building boiler fine; the fault is in the flat.',
  'owner: with the report');
select results_eq($$select flats, repairs, repairs_needing_ok from owner_month('2026-11-15')$$,
  $$values (4, 3, 1)$$,
  'owner: four flats; November''s repairs (two in the plan, one job) and the one that needs her OK');
select ok((select occupancy_pct between 1 and 100 from owner_month('2026-11-15')), 'owner: occupancy in percent');
select results_eq($$select company, contact_name, contact_phone from owner_profile()$$,
  $$values ('Lindenhof Grundbesitz GmbH'::text, 'Jonas Albrecht'::text, '+49 171 39200 55'::text)$$,
  'owner: her company, and her contact in Property Management from the property');
select is((select count(*) from jobs)::int, 0, 'owner: still no jobs directly');
select is((select count(*) from events)::int, 0, 'owner: still no events directly');
select is((select count(*) from cleaning_and_repairs)::int, 0, 'owner: still no maintenance plan directly');
select throws_ok($$insert into events (job_id, kind, summary, actor_kind, actor_person_id)
  values ('J-1', 'owner_consent_given', 'I agree', 'owner', '7744564f62565b04b93a2314')$$, '42501', null,
  'owner: never writes the timeline; the answer goes through the server');
select throws_ok($$update jobs set owner_consent = 'given', status = 'in_progress', waiting_for = null where id = 'J-1'$$,
  '42501', null, 'owner: never updates a job');

-- Mehmet Aksoy sees only his -----------------------------------------------------------------

reset role;
select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "owner", "person_id": "2fcb089de60880a30459fbe0"}}');
set local role authenticated;
select results_eq($$select job_id from owner_requests()$$, $$values ('J-2'::text)$$, 'other owner: only his request');
select results_eq($$select job_id from owner_updates()$$, $$values ('J-5'::text)$$, 'other owner: only his flats'' jobs');
select results_eq($$select flats, repairs_needing_ok from owner_month('2026-11-15')$$, $$values (2, 1)$$,
  'other owner: his two flats and his own request; Frau Weiß''s is not his');

-- Not owners ------------------------------------------------------------------------------------

reset role;
select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "management", "person_id": "8f743b3dd2a2a18bd68c8663", "team_id": "9b16942684b928b98f33f5f4"}}');
set local role authenticated;
select is((select count(*) from owner_requests())::int, 0, 'management: owner_requests() is only for owners');
select is((select count(*) from owner_updates())::int, 0, 'management: owner_updates() is only for owners');
select is((select count(*) from owner_profile())::int, 0, 'management: owner_profile() is only for owners');

reset role;
select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "guest", "reservation_id": "rsv-3eeb36b503f1", "person_id": "7744564f62565b04b93a2314"}}');
set local role authenticated;
select is((select count(*) from owner_requests())::int, 0, 'guest: no owner requests, even with an owner''s person_id');
select results_eq($$select flats from owner_month('2026-11-15')$$, $$values (0)$$, 'guest: no flats of their own');

reset role;
set local role anon;
select throws_ok($$select * from owner_requests()$$, '42501', null, 'anon: cannot call owner_requests()');
select throws_ok($$select * from owner_updates()$$, '42501', null, 'anon: cannot call owner_updates()');
select throws_ok($$select * from owner_month('2026-11-15')$$, '42501', null, 'anon: cannot call owner_month()');
select throws_ok($$select * from owner_profile()$$, '42501', null, 'anon: cannot call owner_profile()');

reset role;
select * from finish();
rollback;
