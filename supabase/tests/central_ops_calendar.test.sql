-- The Central Ops calendar: the extensions guests asked for that the agent
-- could not book, through public.central_ops_extension_asks(). Run with `npm run test:db`
-- after `npm run db:reset` (needs data/ loaded).

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(8);

create function pg_temp.as_user(claims jsonb) returns void language sql as $$
  select set_config('request.jwt.claims', claims::text, true);
$$;

-- Arjun (Hofgarten Classic 3) asked to stay until 7 Dec: refused, the next guest arrives.
-- Daniel asked, was offered, and booked it. Lucas asked, was refused, and his case is resolved.
insert into cases (id, reservation_resource_id, title, guest_title, urgency) values
  ('C-1', 'rsv-42e3c5922f83', 'Stay extension', 'Staying longer', 'low'),
  ('C-2', 'rsv-198d6c3f0eda', 'Stay extension', 'Staying longer', 'low'),
  ('C-3', 'rsv-3eeb36b503f1', 'Stay extension', 'Staying longer', 'low'),
  ('C-4', 'rsv-02979f46a940', 'Stay extension', 'Staying longer', 'low');
update cases set status = 'resolved', resolved_at = now() where id = 'C-3';
insert into events (case_id, kind, summary, actor_kind, visibility, data, occurred_at) values
  ('C-1', 'stay_change_refused', 'Stay not extended: the next guest arrives on 2026-11-30', 'agent', 'internal',
   '{"change": "extension", "reason": "unit_taken", "until": "2026-12-07"}', '2026-11-28 08:06+01'),
  ('C-2', 'stay_change_refused', 'Stay not extended', 'agent', 'internal', '{"change": "extension", "reason": "unit_taken", "until": null}', '2026-11-28 08:00+01'),
  ('C-2', 'stay_change_booked', 'Booked', 'agent', 'internal', '{"change": "extension"}', '2026-11-28 09:00+01'),
  ('C-3', 'stay_change_refused', 'Stay not extended', 'agent', 'internal', '{"change": "extension", "reason": "unit_taken"}', '2026-11-28 08:00+01'),
  ('C-4', 'stay_change_refused', 'Stay not extended', 'agent', 'internal', '{"change": "extension", "reason": "unit_taken", "until": "2026-02-30"}', '2026-11-28 08:10+01');

select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "central_ops", "person_id": "b98583a0916569eacd8924b7", "team_id": "d615bfffe2e77d0a4438ee2d"}}');
set local role authenticated;
select results_eq($$ select case_id, reservation_id, until from public.central_ops_extension_asks() $$,
  $$ values ('C-1'::text, 'rsv-42e3c5922f83'::text, '2026-12-07'::date), ('C-4', 'rsv-02979f46a940', null) $$,
  'central ops: only open cases whose last extension step was a refusal, with the date asked for; a date that does not exist is no date, not an error');
select is_empty($$ select 1 from cases $$, 'central ops still reads no cases directly');
select is_empty($$ select 1 from events $$, 'central ops still reads no events directly');
reset role;

select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "admin", "person_id": "919ae209cf23eb045146fd17", "team_id": "6213096e4461829f8814e3d4"}}');
set local role authenticated;
select is((select count(*)::int from public.central_ops_extension_asks()), 2, 'admin: sees the same asks');
reset role;

select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "management", "person_id": "8f743b3dd2a2a18bd68c8663", "team_id": "9b16942684b928b98f33f5f4"}}');
set local role authenticated;
select is_empty($$ select * from public.central_ops_extension_asks() $$, 'management: no rows');
reset role;

select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "guest", "reservation_id": "rsv-42e3c5922f83"}}');
set local role authenticated;
select is_empty($$ select * from public.central_ops_extension_asks() $$, 'guest: no rows, not even their own');
reset role;

select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "finops", "person_id": "b70a98b6b1274b9dba32e5ec", "team_id": "b21db76907404416e650f22c"}}');
set local role authenticated;
select is_empty($$ select * from public.central_ops_extension_asks() $$, 'finops: no rows');
reset role;

set local role anon;
select throws_ok($$ select * from public.central_ops_extension_asks() $$, '42501', null, 'anon may not call it');
reset role;

select * from finish();
rollback;
