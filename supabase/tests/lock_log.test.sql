-- The lock log (package 17): admins read it all, a guest only the rows of their
-- own stay, nobody but our server writes, and rows never change.
-- Run with `npm run test:db` after `npm run db:reset` (uses Arbio's locks and reservations).

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(9);

create function pg_temp.as_user(claims jsonb) returns void language sql as $$
  select set_config('request.jwt.claims', claims::text, true);
$$;

-- Daniel opens the gate with his code; another guest's code at the same gate.
insert into lock_log (lock_id, reservation_resource_id, report, occurred_at)
values ('sml-66f47d830895', 'rsv-198d6c3f0eda', 'code_used', '2026-11-28T23:41:00+01:00'),
       ('sml-66f47d830895', 'rsv-3eeb36b503f1', 'code_used', '2026-11-28T23:30:00+01:00'),
       ('sml-a8eb8ee4c426', null, 'battery_critical', '2026-11-28T18:30:00+01:00');

select throws_ok(
  $$insert into lock_log (lock_id, report, occurred_at) values ('sml-66f47d830895', 'door_kicked', now())$$,
  '23514', null, 'only the reports a lock or a remote opening can make');

-- Daniel, guest ---------------------------------------------------------------------
select pg_temp.as_user(jsonb_build_object('role', 'authenticated',
  'app_metadata', jsonb_build_object('role', 'guest', 'reservation_id', 'rsv-198d6c3f0eda')));
set local role authenticated;

select results_eq($$select reservation_resource_id from lock_log$$, $$values ('rsv-198d6c3f0eda'::text)$$, 'guest: only the rows of his own stay');
select throws_ok($$insert into lock_log (lock_id, report, occurred_at) values ('sml-66f47d830895', 'code_used', now())$$, '42501', null, 'guest: cannot write the log');

-- Anonymous session -----------------------------------------------------------------
reset role;
select pg_temp.as_user('{"role": "authenticated", "is_anonymous": true}');
set local role authenticated;
select is((select count(*) from lock_log)::int, 0, 'no role: reads nothing');

-- Property Management: not an admin ---------------------------------------------------
reset role;
select pg_temp.as_user(jsonb_build_object('role', 'authenticated', 'app_metadata', jsonb_build_object(
  'role', 'management', 'person_id', 'ee1603d1d91df0af67ac0065', 'team_id', '9b16942684b928b98f33f5f4')));
set local role authenticated;
select is((select count(*) from lock_log)::int, 0, 'management: reads nothing');

-- Lena, Guest Communication (admin) -------------------------------------------------
reset role;
select pg_temp.as_user(jsonb_build_object('role', 'authenticated', 'app_metadata', jsonb_build_object(
  'role', 'admin', 'person_id', '80204b2637f39f058f9823c3', 'team_id', '6213096e4461829f8814e3d4')));
set local role authenticated;
select is((select count(*) from lock_log)::int, 3, 'admin: reads every row');
select throws_ok($$delete from lock_log$$, '42501', null, 'admin: cannot delete');

-- Our server ------------------------------------------------------------------------
reset role;
set local role service_role;
select lives_ok($$insert into lock_log (lock_id, reservation_resource_id, report, occurred_at) values ('sml-a8eb8ee4c426', 'rsv-198d6c3f0eda', 'opened_remotely', now())$$, 'server: writes');
select throws_ok($$update lock_log set report = 'code_used'$$, '42501', null, 'server: rows never change');

select * from finish();
rollback;
