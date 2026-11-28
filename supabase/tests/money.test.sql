-- The FinOps desk (money_items): who reads it, that only the server writes it,
-- and that payments and invoices follow Arbio's bookings. Run with
-- `npm run test:db` after `npm run db:reset` (needs data/ loaded).

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(16);

create function pg_temp.as_user(claims jsonb) returns void language sql as $$
  select set_config('request.jwt.claims', claims::text, true);
$$;

-- From the bookings -------------------------------------------------------------------

select is((select count(*)::int from money_items where kind = 'payment' and status = 'open'),
  (select count(*)::int from reservations
   where payment_state in ('awaiting_charge', 'partially_paid', 'pending') and lifecycle_state <> 'cancelled'),
  'every booking not charged yet, partly paid or pending is an open payment');
select is((select amount_eur from money_items where source_key = 'payment:rsv-a461f8854adb'), 40.00::numeric(10, 2),
  'a partly paid booking: the open rest (Emma Berger, 580.59 € of which 540.59 € paid)');
select is((select count(*)::int from money_items where kind = 'invoice'),
  (select count(*)::int from reservations where doc -> 'operationalData' ->> 'invoiceTo' is not null),
  'every booking billed to a company is an invoice');
select is((select count(*)::int from money_items m join reservations r on r.resource_id = m.reservation_resource_id
           where m.kind = 'payment' and r.lifecycle_state = 'cancelled'), 0, 'a cancelled booking is no payment to chase');

-- Integrity ---------------------------------------------------------------------------

select throws_ok($$insert into money_items (kind, reservation_resource_id, amount_eur, reason, status)
                   values ('refund', 'rsv-3eeb36b503f1', 236, 'heating', 'done')$$,
  '23514', null, 'done needs the time it was done');
select throws_ok($$insert into money_items (kind, reservation_resource_id, amount_eur, reason, photo_paths)
                   values ('refund', 'rsv-3eeb36b503f1', 236, 'heating', '{a.jpg}')$$,
  '23514', null, 'only a deposit claim carries photos');
select throws_ok($$insert into money_items (kind, reservation_resource_id, amount_eur, reason)
                   values ('refund', 'rsv-3eeb36b503f1', -5, 'heating')$$,
  '23514', null, 'no negative amounts');

-- Who reads ----------------------------------------------------------------------------

create temp table fx as select count(*)::int as items from money_items;
grant select on fx to authenticated;

-- FinOps: Nadia
select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "finops", "person_id": "b70a98b6b1274b9dba32e5ec", "team_id": "b21db76907404416e650f22c"}}');
set local role authenticated;
select is((select count(*)::int from money_items), (select items from fx), 'finops: reads every money thing');
select throws_ok($$insert into money_items (kind, reservation_resource_id, amount_eur, reason) values ('refund', 'rsv-3eeb36b503f1', 1, 'x')$$,
  '42501', null, 'finops: cannot add one, the server does');
select throws_ok($$update money_items set status = 'done', done_at = now()$$, '42501', null, 'finops: marks done only through the server');

-- Guest Experience: Priya (admin)
reset role;
select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "admin", "person_id": "326e4d325e96b1ed479694dd", "team_id": "b3ec11eccd4788afec67f392"}}');
set local role authenticated;
select is((select count(*)::int from money_items), (select items from fx), 'admin: reads every money thing');
select ok((select items from fx) > 0, 'there are money things to read');

-- Everyone else reads none.
reset role;
select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "management", "person_id": "8f743b3dd2a2a18bd68c8663", "team_id": "9b16942684b928b98f33f5f4"}}');
set local role authenticated;
select is((select count(*)::int from money_items), 0, 'management: no money things');

reset role;
select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "central_ops", "person_id": "x", "team_id": "y"}}');
set local role authenticated;
select is((select count(*)::int from money_items), 0, 'central ops: no money things');

reset role;
select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "guest", "reservation_id": "rsv-a461f8854adb"}}');
set local role authenticated;
select is((select count(*)::int from money_items), 0, 'a guest: not even their own payment');

reset role;
set local role anon;
select throws_ok($$select * from money_items$$, '42501', null, 'anon: nothing');

reset role;
select * from finish();
rollback;
