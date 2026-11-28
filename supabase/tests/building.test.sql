-- Building management's emails: who reads them, that nobody reads the token
-- hash, and the rules every row keeps. Run with `npm run test:db` after `npm run db:reset`.

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(11);

create function pg_temp.as_user(claims jsonb) returns void language sql as $$
  select set_config('request.jwt.claims', claims::text, true);
$$;

insert into cases (id, reservation_resource_id, title, guest_title, urgency) values ('C-99101', 'rsv-3eeb36b503f1', 'No heating', 'Heating', 'high');
insert into building_emails (id, place_resource_id, case_ids, to_name, to_address, facts, status, sent_at, sent_by_id, token_hash, token_expires_at)
values ('6a1f0c3e-1d2b-4c5d-8e9f-0a1b2c3d4e5f', 'bld-650cdd7b0c00', '{C-99101}', 'Hausverwaltung Lindenhof', 'notdienst@hv-lindenhof.example',
        '{"place": "Lindenhof, Hinterhaus"}', 'sent', now(), '8f743b3dd2a2a18bd68c8663', 'secret-hash', now() + interval '7 days');

-- Rules every row keeps ---------------------------------------------------------------

select throws_ok($$insert into building_emails (place_resource_id, to_name, to_address, facts, status) values ('bld-650cdd7b0c00', 'x', 'x@x', '{}', 'sent')$$,
  '23514', null, 'a sent email has its sender, time and token');
select throws_ok($$update building_emails set status = 'answered', answered_at = now(), reply_status = 'planned', reply_name = 'K.' where id = '6a1f0c3e-1d2b-4c5d-8e9f-0a1b2c3d4e5f'$$,
  '23514', null, 'a planned answer has its expected time');
insert into building_emails (place_resource_id, to_name, to_address, facts) values ('bld-650cdd7b0c00', 'x', 'x@x', '{}');
select throws_ok($$insert into building_emails (place_resource_id, to_name, to_address, facts) values ('bld-650cdd7b0c00', 'x', 'x@x', '{}')$$,
  '23505', null, 'one open draft per building');

-- Who reads ---------------------------------------------------------------------------

select pg_temp.as_user(jsonb_build_object('role', 'authenticated',
  'app_metadata', jsonb_build_object('role', 'guest', 'reservation_id', 'rsv-3eeb36b503f1')));
set local role authenticated;
select is((select count(*) from building_emails)::int, 0, 'guest: not even the email about her case');
select is((select count(*) from building_contacts)::int, 0, 'guest: no building contacts');

reset role;
select pg_temp.as_user(jsonb_build_object('role', 'authenticated', 'app_metadata', jsonb_build_object(
  'role', 'management', 'person_id', 'ee1603d1d91df0af67ac0065', 'team_id', '9b16942684b928b98f33f5f4')));
set local role authenticated;
select is((select count(*) from building_emails where id = '6a1f0c3e-1d2b-4c5d-8e9f-0a1b2c3d4e5f')::int, 1, 'management: reads the email');
select throws_ok($$select token_hash from building_emails$$, '42501', null, 'management: never the token hash');
select throws_ok($$update building_emails set to_address = 'me@evil.example'$$, '42501', null, 'management: writes only through the server');

reset role;
select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "admin"}}');
set local role authenticated;
select is((select count(*) from building_emails where id = '6a1f0c3e-1d2b-4c5d-8e9f-0a1b2c3d4e5f')::int, 1, 'admin: reads the email');

reset role;
select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "finops"}}');
set local role authenticated;
select is((select count(*) from building_emails)::int, 0, 'finops: no building emails');

reset role;
set local role anon;
select throws_ok($$select id from building_emails$$, '42501', null, 'anon: nothing, the reply form goes through the server');

select * from finish();
rollback;
