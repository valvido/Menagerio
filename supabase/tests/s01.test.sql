-- S01, heating stops on a cold Saturday, stored step by step the way our server
-- will store it (as service_role), and read back as each person in the scenario.
-- Steps follow scenario 2 in jury-technical-documentation/user-scenarios.md.
-- Run with `npm run test:db` after `npm run db:reset` (needs data/ loaded).
--
-- Anna Zielińska, Lindenhof Loft 31: rsv-3eeb36b503f1, unt-a80ad179fd0b.
-- Camille Moreau, Garden Flat 02 in the same building bld-650cdd7b0c00: rsv-02979f46a940.
-- Property Management Berlin 9b16942684b928b98f33f5f4: Jonas 8f743b3dd2a2a18bd68c8663,
-- Sophie ee1603d1d91df0af67ac0065. Vienna e309a2241b05cd22a6e76725: Katharina 0f4b0b0bd3d1d4ea1f71edbf.
-- Guest Communication: Aylin 919ae209cf23eb045146fd17. Haustechnik Kowalczyk b70fe5232d0d2703da973a5d.

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(43);

-- Ids the steps create. Sequences don't roll back, so case and job numbers
-- differ from run to run: keep them here instead of hard-coding C-2040.
create temporary table s01 (key text primary key, id text not null);
grant select, insert on s01 to service_role, authenticated;

create function pg_temp.id(k text) returns text language sql stable as $$
  select id from s01 where key = k
$$;

create function pg_temp.as_server() returns void language sql as $$
  select set_config('request.jwt.claims', '{"role": "service_role"}', true);
  select set_config('role', 'service_role', true);
$$;

create function pg_temp.as_guest(rsv text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'is_anonymous', true,
    'app_metadata', jsonb_build_object('role', 'guest', 'reservation_id', rsv))::text, true);
  select set_config('role', 'authenticated', true);
$$;

create function pg_temp.as_staff(app_role text, person text, team text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated',
    'app_metadata', jsonb_build_object('role', app_role, 'person_id', person, 'team_id', team))::text, true);
  select set_config('role', 'authenticated', true);
$$;

-- 1 · Anna writes; the agent follows the heating rule; the reset fails -----------------

select pg_temp.as_server();

with h as (insert into handled_events (actor, id, type) values ('guest:rsv-3eeb36b503f1', 's01-evt-1', 'guest.said') on conflict (actor, id) do nothing returning id)
select is((select id from h), 's01-evt-1', '1: the server records the incoming event');

with c as (
  insert into cases (reservation_resource_id, title, guest_title, urgency, rule_id)
  select 'rsv-3eeb36b503f1', 'No heating in Loft 31, reset failed', 'Heating', 'urgent', r.id
  from rules r where r.title = 'No heating or hot water in the unit'
  returning id
)
insert into s01 select 'anna_case', id from c;

insert into messages (reservation_resource_id, case_id, author_kind, visibility, body) values
  ('rsv-3eeb36b503f1', pg_temp.id('anna_case'), 'guest', 'guest', 'The heating is off and it is freezing.'),
  ('rsv-3eeb36b503f1', pg_temp.id('anna_case'), 'agent', 'guest', 'You told us the heating is off. Let us try a reset.');

insert into events (case_id, kind, summary, actor_kind, visibility, guest_line) values
  (pg_temp.id('anna_case'), 'case_opened', 'You told us the heating is off.', 'agent', 'guest', 'You told us the heating is off.');
insert into events (case_id, kind, summary, why, actor_kind, rule_id, visibility)
select pg_temp.id('anna_case'), k, s, w, 'agent', r.id, 'internal'
from rules r, (values
  ('rule_followed', 'Following "No heating or hot water in the unit"', 'Guest reports no heating'),
  ('rule_failed', 'Reset did not help', 'Radiators still cold after two minutes')) as v (k, s, w)
where r.title = 'No heating or hot water in the unit';
update rules set times_used = times_used + 1 where title = 'No heating or hot water in the unit';

select ok(pg_temp.id('anna_case') ~ '^C-[0-9]+$' and substr(pg_temp.id('anna_case'), 3)::int >= 2040,
  '1: case ids are C- and a number from 2040');
with h as (insert into handled_events (actor, id, type) values ('guest:rsv-3eeb36b503f1', 's01-evt-1', 'guest.said') on conflict (actor, id) do nothing returning id)
select is((select count(*) from h)::int, 0, '1: the same event again is recognised as handled');
select is((select times_used from rules where title = 'No heating or hot water in the unit'), 1,
  '1: following the rule counts it as used');

reset role;
select pg_temp.as_guest('rsv-3eeb36b503f1');
select results_eq($$select id, guest_title, status::text from guest_requests()$$,
  $$select pg_temp.id('anna_case'), 'Heating'::text, 'in_progress'::text$$, '1: Anna sees her request as Heating, in progress');
select is((select count(*) from messages)::int, 2, '1: Anna sees her message and the agent''s');
select results_eq($$select guest_line from events$$, $$values ('You told us the heating is off.'::text)$$,
  '1: Anna sees the guest line, not the rule the agent followed');

-- 2 · The agent opens an urgent repair job, waiting for Property Management to decide -------

reset role;
select pg_temp.as_server();

with j as (
  insert into jobs (kind, title, scope, unit_resource_id, handed_to_id, dispatched_to_id, urgency, due_at,
                    status, waiting_for, decision_options)
  values ('repair', 'Heating technician for Lindenhof Loft 31', 'unit', 'unt-a80ad179fd0b',
          '9b16942684b928b98f33f5f4', 'b70fe5232d0d2703da973a5d', 'urgent', '2026-11-28T11:00:00+01:00',
          'waiting', 'decision',
          '[{"id": "today", "label": "Today 16:00, weekend surcharge", "costEur": 180, "when": "2026-11-28T16:00:00+01:00", "needsOwnerConsent": false},
            {"id": "monday", "label": "Monday 08:00, normal rate", "costEur": 95, "when": "2026-11-30T08:00:00+01:00", "needsOwnerConsent": false}]')
  returning id
)
insert into s01 select 'repair_job', id from j;
insert into case_jobs (case_id, job_id) values (pg_temp.id('anna_case'), pg_temp.id('repair_job'));
insert into events (case_id, job_id, kind, summary, actor_kind, visibility, guest_line) values
  (pg_temp.id('anna_case'), pg_temp.id('repair_job'), 'job_opened',
   'We are booking a heating technician.', 'agent', 'guest', 'We are booking a heating technician.');
insert into notifications (channel, to_address, to_person_id, job_id, body, dedupe_key)
values ('sms', '+4917139200053', 'ee1603d1d91df0af67ac0065', pg_temp.id('repair_job'),
        'Urgent: decide on a heating technician for Lindenhof Loft 31', 'job:' || pg_temp.id('repair_job') || ':urgent_on_call');

select ok(pg_temp.id('repair_job') ~ '^J-[0-9]+$' and substr(pg_temp.id('repair_job'), 3)::int >= 5120,
  '2: job ids are J- and a number from 5120');
with n as (
  insert into notifications (channel, to_address, body, dedupe_key)
  values ('sms', '+4917139200053', 'again', 'job:' || pg_temp.id('repair_job') || ':urgent_on_call')
  on conflict (dedupe_key) do nothing returning dedupe_key
)
select is((select count(*) from n)::int, 0, '2: the same alert is queued only once');
select throws_ok($$update jobs set status = 'in_progress' where id = pg_temp.id('repair_job')$$, '23514', null,
  '2: a job cannot leave waiting without clearing what it waits for');

reset role;
select pg_temp.as_staff('management', 'ee1603d1d91df0af67ac0065', '9b16942684b928b98f33f5f4');
select results_eq($$select id from jobs$$, $$select pg_temp.id('repair_job')$$, '2: Sophie (Berlin) sees the repair job');
select results_eq($$select id from cases$$, $$select pg_temp.id('anna_case')$$, '2: Sophie sees the case it serves');
select is((select count(*) from messages)::int, 0, '2: Sophie never reads Anna''s messages');
select is((select count(*) from events)::int, 4, '2: Sophie sees the case''s timeline, internal lines included');

reset role;
select pg_temp.as_staff('management', '0f4b0b0bd3d1d4ea1f71edbf', 'e309a2241b05cd22a6e76725');
select is((select count(*) from jobs)::int, 0, '2: Katharina (Vienna) does not see Berlin''s job');
select is((select count(*) from events)::int, 0, '2: nor its timeline');

reset role;
select pg_temp.as_guest('rsv-3eeb36b503f1');
select is((select count(*) from events where guest_line = 'We are booking a heating technician.')::int, 1,
  '2: Anna sees that a technician is being booked');
select is((select count(*) from jobs)::int, 0, '2: Anna does not read jobs');

-- 3 · Property Management decides; the technician comes ------------------------------

reset role;
select pg_temp.as_server();

select throws_ok($$update jobs set decision = 'tomorrow', decided_by_id = '8f743b3dd2a2a18bd68c8663', decided_at = now()
  where id = pg_temp.id('repair_job')$$, '23514', null, '3: the decision must be one of the prepared options');
select throws_ok($$update jobs set held_by_id = 'b70fe5232d0d2703da973a5d' where id = pg_temp.id('repair_job')$$, '23514', null,
  '3: a job is held by a colleague, not by the outside company');

update jobs set decision = 'today', decided_by_id = '8f743b3dd2a2a18bd68c8663', decided_at = '2026-11-28T11:20:00+01:00',
  status = 'in_progress', waiting_for = null, held_by_id = '8f743b3dd2a2a18bd68c8663', stage = 'accepted',
  booked_for = '2026-11-28T19:15:00+01:00'
where id = pg_temp.id('repair_job');

select throws_ok($$insert into events (job_id, kind, summary, actor_kind, visibility)
  values (pg_temp.id('repair_job'), 'partner_called', 'Technician called', 'partner', 'internal')$$, '23514', null,
  '3: a partner''s call names the company');
insert into events (job_id, kind, summary, actor_kind, actor_person_id, visibility, data) values
  (pg_temp.id('repair_job'), 'partner_called', 'Kowalczyk: delayed by another emergency, arrives 19:15', 'partner',
   'b70fe5232d0d2703da973a5d', 'internal', '{"channel": "phone"}');
insert into events (job_id, kind, summary, actor_kind, visibility, guest_line) values
  (pg_temp.id('repair_job'), 'job_booked', 'Technician arrives 19:15', 'agent', 'guest', 'Technician arrives 19:15');

select results_eq($$select decision, held_by_id, status::text from jobs where id = pg_temp.id('repair_job')$$,
  $$values ('today'::text, '8f743b3dd2a2a18bd68c8663'::text, 'in_progress'::text)$$,
  '3: Jonas chose today and holds the job');

reset role;
select pg_temp.as_guest('rsv-3eeb36b503f1');
select is((select count(*) from events where guest_line = 'Technician arrives 19:15')::int, 1,
  '3: Anna sees when the technician arrives');
select is((select count(*) from events where visibility = 'internal')::int, 0,
  '3: Anna never sees the technician''s call');

-- 4 · Camille in Garden Flat 02 reports the same: one building check for both -----------

reset role;
select pg_temp.as_server();

with c as (
  insert into cases (reservation_resource_id, title, guest_title, urgency)
  values ('rsv-02979f46a940', 'No heating in Garden Flat 02, same building', 'Heating', 'high')
  returning id
)
insert into s01 select 'camille_case', id from c;
insert into events (case_id, kind, summary, actor_kind, visibility, guest_line) values
  (pg_temp.id('camille_case'), 'case_opened', 'You told us the heating is off.', 'agent', 'guest', 'You told us the heating is off.');

with j as (
  insert into jobs (kind, title, scope, property_resource_id, handed_to_id, urgency, due_at)
  values ('check', 'Check the heating for the whole building', 'multi_unit', 'bld-650cdd7b0c00',
          '9b16942684b928b98f33f5f4', 'urgent', '2026-11-28T11:30:00+01:00')
  returning id
)
insert into s01 select 'building_job', id from j;
insert into case_jobs (case_id, job_id) values
  (pg_temp.id('anna_case'), pg_temp.id('building_job')), (pg_temp.id('camille_case'), pg_temp.id('building_job'));
insert into events (job_id, kind, summary, actor_kind, visibility, guest_line) values
  (pg_temp.id('building_job'), 'job_opened', 'We are checking the heating for the whole building.', 'agent', 'guest',
   'We are checking the heating for the whole building.');

select throws_ok($$insert into jobs (kind, title, scope, property_resource_id, handed_to_id, urgency, due_at)
  values ('check', 'x', 'multi_unit', 'unt-f781c5368a2e', '9b16942684b928b98f33f5f4', 'urgent', now())$$, '23514', null,
  '4: a multi-unit job covers a building or property, not a unit');

reset role;
select pg_temp.as_guest('rsv-02979f46a940');
select results_eq($$select id from guest_requests()$$, $$select pg_temp.id('camille_case')$$, '4: Camille sees only her own request');
select results_eq($$select guest_line from events order by id$$,
  $$values ('You told us the heating is off.'::text), ('We are checking the heating for the whole building.')$$,
  '4: Camille sees her case and the building check, nothing of Anna''s case or repair');

reset role;
select pg_temp.as_guest('rsv-3eeb36b503f1');
select is((select count(*) from events where guest_line = 'We are checking the heating for the whole building.')::int, 1,
  '4: Anna sees the building check too');
select is((select count(*) from events where case_id = pg_temp.id('camille_case'))::int, 0,
  '4: Anna does not see Camille''s case');

-- 5 · Anna asks for a person; Aylin takes over, sends the edited draft, hands back ---------

reset role;
select pg_temp.as_server();

select throws_ok($$update cases set status = 'needs_you', needs_you_reason = 'guest_asked' where id = pg_temp.id('anna_case')$$,
  '23514', null, '5: a case cannot need a person without a handover note');
update cases set status = 'needs_you', needs_you_reason = 'guest_asked',
  handover_note = 'Reset failed. Repair job booked for 19:15. Building check open. Guest asked for a person.'
where id = pg_temp.id('anna_case');
insert into events (case_id, kind, summary, actor_kind, visibility) values
  (pg_temp.id('anna_case'), 'needs_you', 'Anna asked for a person', 'agent', 'internal');

with d as (
  insert into messages (reservation_resource_id, case_id, author_kind, visibility, body, draft_status)
  values ('rsv-3eeb36b503f1', pg_temp.id('anna_case'), 'agent', 'internal',
          'The technician comes at 19:15. We can bring an electric heater now.', 'open')
  returning id::text
)
insert into s01 select 'draft', id from d;

select throws_ok($$update cases set taken_over_by_id = '919ae209cf23eb045146fd17', taken_over_at = now() where id = pg_temp.id('anna_case')$$,
  '23514', null, '5: a colleague who takes over clears needs you in the same change');
update cases set status = 'in_progress', needs_you_reason = null,
  taken_over_by_id = '919ae209cf23eb045146fd17', taken_over_at = '2026-11-28T12:05:00+01:00'
where id = pg_temp.id('anna_case');
insert into messages (reservation_resource_id, case_id, author_kind, author_person_id, author_name, visibility, body, draft_id)
values ('rsv-3eeb36b503f1', pg_temp.id('anna_case'), 'colleague', '919ae209cf23eb045146fd17', 'Aylin', 'guest',
        'Hi Anna, Aylin here. The technician comes at 19:15, and Jonas brings a heater within the hour.', pg_temp.id('draft')::uuid);
update messages set draft_status = 'sent' where id = pg_temp.id('draft')::uuid;
update cases set taken_over_by_id = null, taken_over_at = null where id = pg_temp.id('anna_case');
insert into events (case_id, kind, summary, actor_kind, actor_person_id, visibility) values
  (pg_temp.id('anna_case'), 'taken_over', 'Aylin took over', 'colleague', '919ae209cf23eb045146fd17', 'internal'),
  (pg_temp.id('anna_case'), 'handed_back', 'Aylin handed back to the agent', 'colleague', '919ae209cf23eb045146fd17', 'internal');

reset role;
select pg_temp.as_guest('rsv-3eeb36b503f1');
select results_eq($$select author_name from messages where author_kind = 'colleague'$$, $$values ('Aylin'::text)$$,
  '5: Anna sees Aylin''s reply');
select is((select count(*) from messages where draft_status is not null)::int, 0, '5: Anna never sees the agent''s draft');
select is((select count(*) from events where kind in ('needs_you', 'taken_over', 'handed_back'))::int, 0,
  '5: Anna never sees the takeover on the timeline');

reset role;
select pg_temp.as_staff('admin', '919ae209cf23eb045146fd17', '6213096e4461829f8814e3d4');
select results_eq($$select draft_status::text from messages where id = pg_temp.id('draft')::uuid$$, $$values ('sent'::text)$$,
  '5: Aylin sees the draft, marked sent');
select ok((select handover_note from cases where id = pg_temp.id('anna_case')) is not null,
  '5: the handover note stays on the case for colleagues');

-- 6 · The repair is done and checked; Anna confirms; the case is resolved --------------------

reset role;
select pg_temp.as_server();

update jobs set outcome = 'fixed_on_site', report = 'Pump replaced, radiators warm.', reported_at = '2026-11-28T20:10:00+01:00'
where id = pg_temp.id('repair_job');
select throws_ok($$update jobs set status = 'done', stage = 'done' where id = pg_temp.id('repair_job')$$, '23514', null,
  '6: a dispatched job is not done before Property Management checked it');
select throws_ok($$update jobs set report = 'x', outcome = null, reported_at = null where id = pg_temp.id('repair_job')$$, '23514', null,
  '6: a report needs an outcome');
update jobs set checked_by_id = '8f743b3dd2a2a18bd68c8663', checked_at = '2026-11-28T20:30:00+01:00', status = 'done', stage = 'done'
where id = pg_temp.id('repair_job');
insert into events (job_id, kind, summary, actor_kind, visibility, guest_line) values
  (pg_temp.id('repair_job'), 'job_done', 'The repair is done.', 'agent', 'guest', 'The repair is done.');

insert into messages (reservation_resource_id, case_id, author_kind, visibility, body) values
  ('rsv-3eeb36b503f1', pg_temp.id('anna_case'), 'agent', 'guest', 'The repair is done. Is it warm again?'),
  ('rsv-3eeb36b503f1', pg_temp.id('anna_case'), 'guest', 'guest', 'Yes, all warm. Thank you!');
update cases set status = 'waiting_on_guest' where id = pg_temp.id('anna_case');
select throws_ok($$update cases set status = 'resolved' where id = pg_temp.id('anna_case')$$, '23514', null,
  '6: a resolved case has a time it was resolved');
update cases set status = 'resolved', guest_confirmed_at = '2026-11-28T20:40:00+01:00', resolved_at = '2026-11-28T20:41:00+01:00'
where id = pg_temp.id('anna_case');
insert into events (case_id, kind, summary, actor_kind, visibility, guest_line) values
  (pg_temp.id('anna_case'), 'case_resolved', 'All done. Glad it is warm again.', 'agent', 'guest', 'All done. Glad it is warm again.');

reset role;
select pg_temp.as_guest('rsv-3eeb36b503f1');
select results_eq($$select status::text, guest_confirmed_at is not null from guest_requests()$$,
  $$values ('resolved'::text, true)$$, '6: Anna sees her request resolved, with her confirmation');
select results_eq($$select guest_line from events order by id$$,
  $$values ('You told us the heating is off.'::text), ('We are booking a heating technician.'), ('Technician arrives 19:15'),
           ('We are checking the heating for the whole building.'), ('The repair is done.'), ('All done. Glad it is warm again.')$$,
  '6: Anna''s request status, line by line');

reset role;
select pg_temp.as_staff('management', 'ee1603d1d91df0af67ac0065', '9b16942684b928b98f33f5f4');
select results_eq($$select id, status::text from jobs order by id$$,
  $$select pg_temp.id('repair_job'), 'done'::text union all select pg_temp.id('building_job'), 'to_do'$$,
  '6: Sophie sees the repair done and the building check still open');
select is((select count(*) from cases)::int, 2, '6: Sophie sees both cases the building check serves');

reset role;
select * from finish();
rollback;
