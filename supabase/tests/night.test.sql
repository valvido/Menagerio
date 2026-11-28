-- The night phone's handover: who reads it, one per night, and a confirmed case names who owns it.
-- Run with `npm run test:db` after `npm run db:reset`.

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(7);

create function pg_temp.as_user(claims jsonb) returns void language sql as $$
  select set_config('request.jwt.claims', claims::text, true);
$$;

-- Fixtures: Daniel's case, handed over by Marek to Lena.
insert into cases (id, reservation_resource_id, title, guest_title, urgency) values ('C-99002', 'rsv-198d6c3f0eda', 'Guest asked for a person', 'Your request', 'medium');
insert into shift_handovers (id, shift_start, from_id, to_id, handed_at)
values ('1f6c5a8e-2a63-4a8b-9a7a-8a1b6c3d2e11', '2026-11-28T23:00:00+01', '17f8847be6bf83c9f64c669a', '80204b2637f39f058f9823c3', now());
insert into shift_handover_cases (handover_id, case_id, mark, line) values ('1f6c5a8e-2a63-4a8b-9a7a-8a1b6c3d2e11', 'C-99002', 'open', 'Battery still flat.');

select throws_ok($$insert into shift_handovers (shift_start, from_id, to_id, handed_at) values ('2026-11-28T23:00:00+01', '17f8847be6bf83c9f64c669a', '80204b2637f39f058f9823c3', now())$$,
  '23505', null, 'one handover per night');
select throws_ok($$update shift_handover_cases set confirmed_at = now()$$, '23514', null, 'a confirmed case names who owns it');
select throws_ok($$update shift_handover_cases set mark = 'burning'$$, '23514', null, 'a case is solved, contained or open');

-- Who reads ----------------------------------------------------------------------

select pg_temp.as_user(jsonb_build_object('role', 'authenticated',
  'app_metadata', jsonb_build_object('role', 'guest', 'reservation_id', 'rsv-198d6c3f0eda')));
set local role authenticated;
select is((select count(*) from shift_handovers)::int + (select count(*) from shift_handover_cases)::int, 0, 'guest: reads no handover, not even about her case');

reset role;
select pg_temp.as_user(jsonb_build_object('role', 'authenticated', 'app_metadata', jsonb_build_object(
  'role', 'management', 'person_id', 'ee1603d1d91df0af67ac0065', 'team_id', '9b16942684b928b98f33f5f4')));
set local role authenticated;
select is((select count(*) from shift_handovers)::int, 0, 'management: no handover');

reset role;
select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "admin"}}');
set local role authenticated;
select is((select count(*) from shift_handover_cases where case_id = 'C-99002')::int, 1, 'admin: reads the handover');
select throws_ok($$update shift_handover_cases set confirmed_by_id = '80204b2637f39f058f9823c3', confirmed_at = now()$$, '42501', null, 'admin: confirms only through the server');

select * from finish();
rollback;
