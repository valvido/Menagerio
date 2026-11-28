-- The Demo page's Reset: after a played day, private.reset_demo_day() returns
-- Menagerio's own data to the seeded state, and only the server may call it,
-- only for a demo. Run with `npm run test:db` after `npm run db:reset` (needs data/ loaded).

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(14);

create function pg_temp.as_server() returns void language sql as $$
  select set_config('request.jwt.claims', '{"role": "service_role"}', true);
  select set_config('role', 'service_role', true);
$$;
create function pg_temp.as_postgres() returns void language sql as $$
  select set_config('role', 'postgres', true);
$$;

-- A played day, the way the server writes it ------------------------------------

create temporary table day (key text primary key, id text not null);
with c as (
  insert into cases (reservation_resource_id, title, guest_title, urgency)
  values ('rsv-3eeb36b503f1', 'No heating in Lindenhof Loft 31', 'Heating', 'urgent') returning id
)
insert into day select 'case', id from c;
with j as (
  insert into jobs (kind, title, scope, unit_resource_id, handed_to_id, urgency, due_at, status)
  values ('repair', 'Heating technician', 'unit', 'unt-a80ad179fd0b', '9b16942684b928b98f33f5f4', 'urgent', now(), 'to_do') returning id
)
insert into day select 'job', id from j;
insert into case_jobs (case_id, job_id) select (select id from day where key = 'case'), (select id from day where key = 'job');
insert into job_members (job_id, person_id) select (select id from day where key = 'job'), 'ee1603d1d91df0af67ac0065';
insert into messages (reservation_resource_id, case_id, author_kind, visibility, body)
select 'rsv-3eeb36b503f1', id, 'guest', 'guest', 'The heating is off.' from day where key = 'case';
insert into events (case_id, kind, summary, actor_kind, visibility, guest_line)
select id, 'case_opened', 'We got your request.', 'agent', 'guest', 'We got your request.' from day where key = 'case';
insert into handled_events (actor, id, type) values ('world', 'world:S01-1020', 'guest.said');
insert into notifications (channel, to_address, body) values ('sms', '+4917139200053', 'Urgent job');
update rules set times_used = times_used + 3 where title = 'No heating or hot water in the unit';
update rules set status = 'active' where source = 'learned';
insert into rules (category, title, applies_when, agent_does, status, source)
values ('stay', 'Guests with a dog', 'A guest asks about a dog.', 'Check the house rules.', 'waiting_for_approval', 'learned');
update smart_locks set battery_level = 2, status = 'offline' where resource_id = (select resource_id from smart_locks order by resource_id limit 1);

-- Who may reset --------------------------------------------------------------------

select set_config('request.jwt.claims', '{"role": "authenticated"}', true);
select set_config('role', 'authenticated', true);
select throws_ok('select private.reset_demo_day()', '42501', null, 'a signed-in user cannot reset the day');
select pg_temp.as_server();
select throws_ok('select private.reset_demo_day()', 'P0001', null, 'the server cannot reset unless it runs the world (WORLD=on)');
select is((select count(*) from cases)::int > 0, true, 'a refused reset changes nothing');

-- Reset ----------------------------------------------------------------------------

select set_config('menagerio.world', 'on', true);
select lives_ok('select private.reset_demo_day()', 'the server running the world resets the day');
select pg_temp.as_postgres();

select is((select count(*) from cases)::int, 0, 'no cases');
select is((select count(*) from jobs)::int + (select count(*) from case_jobs)::int + (select count(*) from job_members)::int, 0, 'no jobs');
select is((select count(*) from messages)::int, 0, 'no messages');
select is((select count(*) from events)::int, 0, 'no events, although they are append-only otherwise');
select is((select count(*) from handled_events)::int, 0, 'no handled events: the world''s events can be played again');
select is((select count(*) from notifications)::int, 0, 'no notifications');
select bag_eq('select * from rules', 'select * from private.demo_seed_rules', 'the Playbook as seeded: times used, learned rules and their status');
select bag_eq('select resource_id, status, battery_level, doc from smart_locks',
              'select resource_id, status, battery_level, doc from private.demo_seed_smart_locks', 'the locks as seeded');
with c as (insert into cases (reservation_resource_id, title, guest_title, urgency) values ('rsv-3eeb36b503f1', 'x', 'x', 'low') returning id)
select is((select id from c), 'C-2040', 'case numbers start again at C-2040');
insert into events (case_id, kind, summary, actor_kind, visibility, guest_line) values ('C-2040', 'case_opened', 'We got your request.', 'agent', 'guest', 'We got your request.');
select throws_ok('delete from events', 'P0001', null, 'events are append-only again after the reset');

select * from finish();
rollback;
