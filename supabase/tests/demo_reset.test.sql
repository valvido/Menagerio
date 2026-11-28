-- The Demo page's Reset: after a played day, private.reset_demo_day() returns
-- Menagerio's own data to the seeded state, and only the server may call it,
-- only for a demo. Run with `npm run test:db` after `npm run db:reset` (needs data/ loaded).

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(23);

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
update workflows set name = 'Renamed while playing' where name = 'No heating or hot water';
insert into workflow_versions (workflow_id, number, trigger, graph)
select id, 2, '{}', '{}' from workflows where name = 'Guest can''t get in';
insert into workflow_runs (case_id, workflow_id, version_id)
select (select id from day where key = 'case'), w.id, w.live_version_id from workflows w where w.name = 'Renamed while playing';
update smart_locks set battery_level = 2, status = 'offline' where resource_id = (select resource_id from smart_locks order by resource_id limit 1);
-- A late check-out, as src/server/stay-changes writes it.
update reservations set departure_date = departure_date + 1,
  doc = jsonb_set(doc, '{pricing,extras}', coalesce(doc #> '{pricing,extras}', '[]'::jsonb) || '[{"name": "Late check-out"}]', true)
where resource_id = 'rsv-3eeb36b503f1';
update access_codes set valid_until = valid_until + interval '1 day', doc = doc || '{"validUntil": "later"}'
where resource_id = (select resource_id from access_codes order by resource_id limit 1);
update cleaning_and_repairs set scheduled_date = scheduled_date + 1, doc = doc || '{"scheduledTime": "16:00"}'
where job_id = (select job_id from cleaning_and_repairs order by job_id limit 1);

-- Who may reset --------------------------------------------------------------------

select set_config('request.jwt.claims', '{"role": "authenticated"}', true);
select set_config('role', 'authenticated', true);
select throws_ok('select private.reset_demo_day()', '42501', null, 'a signed-in user cannot reset the day');
select pg_temp.as_server();
select throws_ok('select private.reset_demo_day()', 'P0001', null, 'the server cannot reset unless it runs the world (WORLD=on)');
select is((select count(*) from cases)::int > 0, true, 'a refused reset changes nothing');

-- Reset ----------------------------------------------------------------------------

-- Realtime streams every deleted row to the screens and stops delivering changes for a while once
-- too many arrive at once (MessagePerSecondRateLimitReached): the day's rows must go without row deletes.
select pg_temp.as_postgres();
create temporary table row_deletes (tbl text);
grant insert on row_deletes to service_role;
create function pg_temp.count_row_delete() returns trigger language plpgsql as $$
begin
  insert into row_deletes values (tg_table_name);
  return old;
end $$;
create trigger count_row_delete after delete on cases for each row execute function pg_temp.count_row_delete();
create trigger count_row_delete after delete on messages for each row execute function pg_temp.count_row_delete();
create trigger count_row_delete after delete on case_jobs for each row execute function pg_temp.count_row_delete();
select pg_temp.as_server();

select set_config('menagerio.world', 'on', true);
select lives_ok('select private.reset_demo_day()', 'the server running the world resets the day');
select pg_temp.as_postgres();

select is((select count(*) from row_deletes)::int, 0, 'the played day goes without a row delete per row, so Realtime is not flooded');
drop trigger count_row_delete on cases;
drop trigger count_row_delete on messages;
drop trigger count_row_delete on case_jobs;
select is((select count(*) from cases)::int, 0, 'no cases');
select is((select count(*) from jobs)::int + (select count(*) from case_jobs)::int + (select count(*) from job_members)::int, 0, 'no jobs');
select is((select count(*) from messages)::int, 0, 'no messages');
select is((select count(*) from events)::int, 0, 'no events, although they are append-only otherwise');
select is((select count(*) from handled_events)::int, 0, 'no handled events: the world''s events can be played again');
select is((select count(*) from notifications)::int, 0, 'no notifications');
select is((select count(*) from workflow_runs)::int, 0, 'no workflow runs');
select bag_eq('select to_jsonb(r) from rules r', $$select doc from private.demo_seed where table_name = 'rules'$$,
  'the Playbook''s rules as seeded: times used, learned rules and their status');
select bag_eq('select to_jsonb(w) from workflows w', $$select doc from private.demo_seed where table_name = 'workflows'$$,
  'the workflows as seeded, live again, linked to their rules');
select bag_eq('select to_jsonb(v) from workflow_versions v', $$select doc from private.demo_seed where table_name = 'workflow_versions'$$,
  'their versions as seeded, without the draft made while playing');
select bag_eq('select jsonb_build_object(''resource_id'', resource_id, ''status'', status, ''battery_level'', battery_level, ''doc'', doc) from smart_locks',
              $$select doc from private.demo_seed where table_name = 'smart_locks'$$, 'the locks as seeded');
select bag_eq('select jsonb_build_object(''resource_id'', resource_id, ''departure_date'', departure_date, ''doc'', doc) from reservations',
              $$select doc from private.demo_seed where table_name = 'reservations'$$, 'stays as seeded: a late check-out is undone, extras too');
select bag_eq('select jsonb_build_object(''resource_id'', resource_id, ''valid_until'', valid_until, ''doc'', doc) from access_codes',
              $$select doc from private.demo_seed where table_name = 'access_codes'$$, 'door codes end as seeded');
select bag_eq('select jsonb_build_object(''job_id'', job_id, ''scheduled_date'', scheduled_date, ''doc'', doc) from cleaning_and_repairs',
              $$select doc from private.demo_seed where table_name = 'cleaning_and_repairs'$$, 'departure cleanings on their seeded day');
with c as (insert into cases (reservation_resource_id, title, guest_title, urgency) values ('rsv-3eeb36b503f1', 'x', 'x', 'low') returning id)
select is((select id from c), 'C-2040', 'case numbers start again at C-2040');
insert into events (case_id, kind, summary, actor_kind, visibility, guest_line) values ('C-2040', 'case_opened', 'We got your request.', 'agent', 'guest', 'We got your request.');
select throws_ok('delete from events', 'P0001', null, 'events are append-only again after the reset');


-- A column added to the Playbook after the seed was taken gets its default.
alter table rules add column added_later text not null default 'default';
select pg_temp.as_server();
select lives_ok('select private.reset_demo_day()', 'a column added to rules later does not break the reset');
select pg_temp.as_postgres();
select is((select count(*) from rules where added_later = 'default')::int, (select count(*) from private.demo_seed where table_name = 'rules')::int,
  'the rules come back with the new column at its default');

select * from finish();
rollback;
