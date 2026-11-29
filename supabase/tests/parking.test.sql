-- Parking holds: one car per space and night, who reads them, that only the
-- server writes them, and the payment that belongs to a hold's case. Run with
-- `npm run test:db` after `npm run db:reset` (needs data/ loaded).
-- Tim rsv-92fda622ad05 and Carlos rsv-7d4f21c4d58c in Kanalblick Loft (unt-01c572fed84c, garage space no. 17).

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(12);

create function pg_temp.as_user(claims jsonb) returns void language sql as $$
  select set_config('request.jwt.claims', claims::text, true);
$$;

insert into cases (id, reservation_resource_id, title, guest_title, urgency) values
  ('C-81', 'rsv-92fda622ad05', 'Parking · Kanalblick Loft', 'Parking', 'low'),
  ('C-82', 'rsv-7d4f21c4d58c', 'Parking · Kanalblick Loft', 'Parking', 'low');
insert into parking_holds (reservation_resource_id, unit_resource_id, space, nights_from, nights_to, amount_eur, case_id, held_at, remind_at, expires_at)
values ('rsv-92fda622ad05', 'unt-01c572fed84c', 'Garage space no. 17', '2026-12-06', '2026-12-08', 30, 'C-81', now(), now() + interval '12 hours', now() + interval '1 day');

-- One car per space and night ----------------------------------------------------------

select throws_ok(
  $$insert into parking_holds (reservation_resource_id, unit_resource_id, space, nights_from, nights_to, amount_eur, case_id, held_at, remind_at, expires_at)
    values ('rsv-7d4f21c4d58c', 'unt-01c572fed84c', 'Garage space no. 17', '2026-12-07', '2026-12-09', 30, 'C-82', now(), now(), now())$$,
  '23P01', null, 'a space held for one stay is not held for another on the same night');
select lives_ok(
  $$insert into parking_holds (reservation_resource_id, unit_resource_id, space, nights_from, nights_to, amount_eur, case_id, held_at, remind_at, expires_at)
    values ('rsv-7d4f21c4d58c', 'unt-01c572fed84c', 'Garage space no. 17', '2026-12-08', '2026-12-09', 15, 'C-82', now(), now(), now())$$,
  'the night after the last one is free again');
select lives_ok(
  $$update parking_holds set status = 'released', released_at = now() where reservation_resource_id = 'rsv-92fda622ad05';
    insert into parking_holds (reservation_resource_id, unit_resource_id, space, nights_from, nights_to, amount_eur, case_id, held_at, remind_at, expires_at)
    values ('rsv-7d4f21c4d58c', 'unt-01c572fed84c', 'Garage space no. 17', '2026-12-06', '2026-12-08', 30, 'C-82', now(), now(), now())$$,
  'a released hold frees its nights');
select throws_ok(
  $$update parking_holds set status = 'booked' where reservation_resource_id = 'rsv-7d4f21c4d58c' and nights_from = '2026-12-06'$$,
  '23514', null, 'a booking needs the time it was booked');
select throws_ok(
  $$insert into parking_holds (reservation_resource_id, unit_resource_id, space, nights_from, nights_to, amount_eur, case_id, held_at, remind_at, expires_at)
    values ('rsv-92fda622ad05', 'unt-01c572fed84c', 'Garage space no. 17', '2026-12-20', '2026-12-20', 0, 'C-81', now(), now(), now())$$,
  '23514', null, 'a hold covers at least one night');

-- The payment of a hold belongs to its case; others still come from the bookings ----------

select lives_ok(
  $$insert into money_items (kind, reservation_resource_id, amount_eur, reason, case_id, source_key)
    values ('payment', 'rsv-92fda622ad05', 30, 'Garage space no. 17: payment link', 'C-81', 'parking:test')$$,
  'a parking payment names the case it serves');
select throws_ok(
  $$insert into money_items (kind, reservation_resource_id, amount_eur, reason, case_id, source_key)
    values ('payment', 'rsv-92fda622ad05', 30, 'something', 'C-81', 'payment:other')$$,
  '23514', null, 'any other payment still has no case');

-- Who reads ----------------------------------------------------------------------------

create temp table fx as select count(*)::int as holds from parking_holds;
grant select on fx to authenticated;

select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "admin", "person_id": "919ae209cf23eb045146fd17", "team_id": "6213096e4461829f8814e3d4"}}');
set local role authenticated;
select is((select count(*)::int from parking_holds), (select holds from fx), 'admin: reads every hold');
select throws_ok($$update parking_holds set status = 'released', released_at = now()$$, '42501', null, 'admin: changes a hold only through the server');

reset role;
select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "finops", "person_id": "b70a98b6b1274b9dba32e5ec", "team_id": "b21db76907404416e650f22c"}}');
set local role authenticated;
select is((select count(*)::int from parking_holds), 0, 'finops: no holds (the payment is on the desk)');

reset role;
select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "guest", "reservation_id": "rsv-92fda622ad05"}}');
set local role authenticated;
select is((select count(*)::int from parking_holds), 0, 'a guest: not even their own hold (they hear of it in the chat)');

reset role;
set local role anon;
select throws_ok($$select * from parking_holds$$, '42501', null, 'anon: nothing');

reset role;
select * from finish();
rollback;
