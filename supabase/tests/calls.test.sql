-- Live assist's calls: who reads them, and one open call per case.
-- Run with `npm run test:db` after `npm run db:reset`.

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(8);

create function pg_temp.as_user(claims jsonb) returns void language sql as $$
  select set_config('request.jwt.claims', claims::text, true);
$$;

-- Fixtures: Anna's case, her call ringing, and her first line.
insert into cases (id, reservation_resource_id, title, guest_title, urgency) values ('C-99001', 'rsv-3eeb36b503f1', 'Guest asked for a person', 'Your request', 'medium');
insert into calls (id, case_id, reservation_resource_id, rang_at) values ('0f6c5a8e-2a63-4a8b-9a7a-8a1b6c3d2e10', 'C-99001', 'rsv-3eeb36b503f1', now());
insert into call_lines (call_id, event_id, speaker, said, english, at)
values ('0f6c5a8e-2a63-4a8b-9a7a-8a1b6c3d2e10', 'world:test-line', 'guest', 'Halo?', 'Hello?', now());

select throws_ok($$insert into calls (case_id, reservation_resource_id, rang_at) values ('C-99001', 'rsv-3eeb36b503f1', now())$$,
  '23505', null, 'one open call per case');
select throws_ok($$update calls set status = 'live' where id = '0f6c5a8e-2a63-4a8b-9a7a-8a1b6c3d2e10'$$,
  '23514', null, 'a live call has a colleague who answered');

-- Who reads ----------------------------------------------------------------------

select pg_temp.as_user(jsonb_build_object('role', 'authenticated',
  'app_metadata', jsonb_build_object('role', 'guest', 'reservation_id', 'rsv-3eeb36b503f1')));
set local role authenticated;
select is((select count(*) from calls)::int + (select count(*) from call_lines)::int, 0, 'guest: not even her own call (she hears it in her conversation)');

reset role;
select pg_temp.as_user(jsonb_build_object('role', 'authenticated', 'app_metadata', jsonb_build_object(
  'role', 'management', 'person_id', 'ee1603d1d91df0af67ac0065', 'team_id', '9b16942684b928b98f33f5f4')));
set local role authenticated;
select is((select count(*) from calls)::int, 0, 'management: no calls');

reset role;
select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "admin"}}');
set local role authenticated;
select is((select count(*) from calls where case_id = 'C-99001')::int, 1, 'admin: reads the call');
select is((select count(*) from call_lines where event_id = 'world:test-line')::int, 1, 'admin: reads its lines');
select throws_ok($$update calls set summary = 'x'$$, '42501', null, 'admin: writes only through the server');
select throws_ok($$insert into call_lines (call_id, event_id, speaker, said, at) values ('0f6c5a8e-2a63-4a8b-9a7a-8a1b6c3d2e10', 'x', 'guest', 'x', now())$$,
  '42501', null, 'admin: adds no line itself');

select * from finish();
rollback;
