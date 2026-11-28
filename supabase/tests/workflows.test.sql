-- Workflows: who reads them, and the version rules the database keeps.
-- Run with `npm run test:db` after `npm run db:reset` (uses the seeded workflows).

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(16);

create function pg_temp.as_user(claims jsonb) returns void language sql as $$
  select set_config('request.jwt.claims', claims::text, true);
$$;

-- Fixtures: a case, and a draft v2 of the lockout workflow.
insert into cases (id, reservation_resource_id, title, urgency) values ('C-1', 'rsv-198d6c3f0eda', 'Cannot get in', 'urgent');
insert into workflow_versions (id, workflow_id, number, trigger, graph)
select '8a0c1f3e-5b1d-4c2a-9f00-0000000001ff', workflow_id, 2, trigger, graph
from workflow_versions where id = '8a0c1f3e-5b1d-4c2a-9f00-000000000101';
insert into workflow_runs (case_id, workflow_id, version_id, current_step_id)
values ('C-1', '8a0c1f3e-5b1d-4c2a-9f00-000000000001', '8a0c1f3e-5b1d-4c2a-9f00-000000000101', 'unlock');

-- Version rules (as the server, which owns the writes) ------------------------------

select throws_ok(
  $$update workflow_versions set graph = '{"start": null, "steps": []}' where id = '8a0c1f3e-5b1d-4c2a-9f00-000000000101'$$,
  '23514', null, 'a published version never changes: cases follow it');
select lives_ok(
  $$update workflow_versions set note = 'Arbio''s lockout process' where id = '8a0c1f3e-5b1d-4c2a-9f00-000000000101'$$,
  'its note may still change');
select lives_ok(
  $$update workflow_versions set graph = '{"start": null, "steps": []}' where id = '8a0c1f3e-5b1d-4c2a-9f00-0000000001ff'$$,
  'a draft may change');
select throws_ok(
  $$insert into workflow_versions (workflow_id, number, trigger, graph) values ('8a0c1f3e-5b1d-4c2a-9f00-000000000001', 3, '{}', '{}')$$,
  '23505', null, 'one draft per workflow at a time');
select throws_ok(
  $$update workflows set live_version_id = '8a0c1f3e-5b1d-4c2a-9f00-0000000001ff' where id = '8a0c1f3e-5b1d-4c2a-9f00-000000000001'$$,
  '23514', null, 'a draft cannot be live');
select throws_ok(
  $$update workflows set live_version_id = '8a0c1f3e-5b1d-4c2a-9f00-000000000102' where id = '8a0c1f3e-5b1d-4c2a-9f00-000000000001'$$,
  '23503', null, 'the live version belongs to its own workflow');
select throws_ok(
  $$insert into workflow_versions (workflow_id, number, status, trigger, graph) values ('8a0c1f3e-5b1d-4c2a-9f00-000000000002', 2, 'waiting_for_approval', '{}', '{}')$$,
  '23514', null, 'only a version the agent drafted waits for approval');
select lives_ok(
  $$update workflow_versions set status = 'published', published_at = now() where id = '8a0c1f3e-5b1d-4c2a-9f00-0000000001ff';
    update workflows set live_version_id = '8a0c1f3e-5b1d-4c2a-9f00-0000000001ff' where id = '8a0c1f3e-5b1d-4c2a-9f00-000000000001'$$,
  'publishing a draft makes it the live version');
select throws_ok(
  $$insert into workflow_runs (case_id, workflow_id, version_id) values ('C-1', '8a0c1f3e-5b1d-4c2a-9f00-000000000001', '8a0c1f3e-5b1d-4c2a-9f00-0000000001ff')$$,
  '23505', null, 'one running workflow per case');
select throws_ok(
  $$insert into workflow_runs (case_id, workflow_id, version_id, status, finished_at) values ('C-1', '8a0c1f3e-5b1d-4c2a-9f00-000000000002', '8a0c1f3e-5b1d-4c2a-9f00-000000000101', 'resolved', now())$$,
  '23503', null, 'a run follows a version of its own workflow');

-- Who reads ----------------------------------------------------------------------

select pg_temp.as_user(jsonb_build_object('role', 'authenticated',
  'app_metadata', jsonb_build_object('role', 'guest', 'reservation_id', 'rsv-198d6c3f0eda')));
set local role authenticated;
select is((select count(*) from workflows)::int + (select count(*) from workflow_versions)::int + (select count(*) from workflow_runs)::int, 0,
  'guest: no workflows, versions or runs, not even their own case''s');

reset role;
select pg_temp.as_user(jsonb_build_object('role', 'authenticated', 'app_metadata', jsonb_build_object(
  'role', 'management', 'person_id', 'ee1603d1d91df0af67ac0065', 'team_id', '9b16942684b928b98f33f5f4')));
set local role authenticated;
select is((select count(*) from workflow_versions)::int, 3, 'management: reads the playbook''s workflows');

reset role;
select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "admin"}}');
set local role authenticated;
select is((select count(*) from workflows)::int, 2, 'admin: reads the workflows');
select is((select count(*) from workflow_runs)::int, 1, 'admin: reads the runs');
select throws_ok($$update workflows set name = 'x'$$, '42501', null, 'admin: writes only through the server');
select throws_ok($$insert into workflow_runs (case_id, workflow_id, version_id) values ('C-1', '8a0c1f3e-5b1d-4c2a-9f00-000000000001', '8a0c1f3e-5b1d-4c2a-9f00-000000000101')$$,
  '42501', null, 'admin: starts no run itself');

select * from finish();
rollback;
