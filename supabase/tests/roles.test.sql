-- Central Ops, FinOps and owners: the role the access token hook gives them,
-- and what each may read. Run with `npm run test:db` after `npm run db:reset`
-- (needs data/ loaded: it uses Arbio's people, properties, units and reservations).

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(54);

create function pg_temp.as_user(claims jsonb) returns void language sql as $$
  select set_config('request.jwt.claims', claims::text, true);
$$;

create function pg_temp.hook(user_id uuid, claims jsonb default '{"app_metadata": {}}') returns jsonb language sql as $$
  select private.custom_access_token_hook(jsonb_build_object('user_id', user_id, 'claims', claims)) -> 'claims' -> 'app_metadata'
$$;

-- Fixtures: something in each of our own tables, so "reads nothing" means something.
create temporary table fx as select (select count(*)::int from reservations) as reservations;
grant select on fx to authenticated;
insert into cases (id, reservation_resource_id, title, guest_title, urgency)
values ('C-1', 'rsv-198d6c3f0eda', 'No heating', 'Your heating', 'urgent');
insert into jobs (id, kind, title, scope, unit_resource_id, handed_to_id, urgency, due_at)
values ('J-1', 'repair', 'Boiler', 'unit', 'unt-a80ad179fd0b', '9b16942684b928b98f33f5f4', 'urgent', now());
insert into case_jobs values ('C-1', 'J-1');
insert into events (case_id, kind, summary, actor_kind, visibility) values ('C-1', 'note', 'Owner must agree', 'agent', 'internal');
insert into messages (reservation_resource_id, case_id, author_kind, visibility, body)
values ('rsv-198d6c3f0eda', 'C-1', 'guest', 'guest', 'It is cold');

-- Access token hook -----------------------------------------------------------------

select is(pg_temp.hook('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a08'),
  '{"role": "central_ops", "person_id": "b98583a0916569eacd8924b7", "team_id": "d615bfffe2e77d0a4438ee2d"}'::jsonb,
  'hook: Felix in Central Ops gets central_ops with person and team');
select is(pg_temp.hook('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a09'),
  '{"role": "finops", "person_id": "b70a98b6b1274b9dba32e5ec", "team_id": "b21db76907404416e650f22c"}'::jsonb,
  'hook: Nadia in FinOps gets finops with person and team');
select is(pg_temp.hook('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a0a'),
  '{"role": "owner", "person_id": "7744564f62565b04b93a2314"}'::jsonb,
  'hook: Frau Weiß gets owner, for Lindenhof Grundbesitz GmbH, without a team');
select is(pg_temp.hook('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a0a',
    '{"app_metadata": {"role": "admin", "team_id": "6213096e4461829f8814e3d4", "provider": "email"}}'),
  '{"role": "owner", "person_id": "7744564f62565b04b93a2314", "provider": "email"}'::jsonb,
  'hook: an owner''s token keeps no role or team it brought along, and keeps what is not ours');
select is(pg_temp.hook(gen_random_uuid(), '{"is_anonymous": true, "app_metadata": {"role": "owner", "person_id": "7744564f62565b04b93a2314"}}'),
  '{}'::jsonb, 'hook: an anonymous session never becomes an owner');

-- An owner's email that is not confirmed gives nothing.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, confirmation_token, recovery_token,
  email_change_token_new, email_change, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', '5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1aff', 'authenticated', 'authenticated',
  'm.aksoy@aksoy-invest.example', '', '', '', '', '', '{}', '{}', now(), now());
select is(pg_temp.hook('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1aff'), '{}'::jsonb, 'hook: an owner with an unconfirmed email gets no role');
update auth.users set email_confirmed_at = now() where id = '5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1aff';
select is(pg_temp.hook('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1aff'),
  '{"role": "owner", "person_id": "2fcb089de60880a30459fbe0"}'::jsonb, 'hook: once confirmed, any owner in people signs in as owner');
update people set status = 'inactive' where id = '2fcb089de60880a30459fbe0';
select is(pg_temp.hook('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1aff'), '{}'::jsonb, 'hook: an owner no longer active gets no role');
update people set status = 'active' where id = '2fcb089de60880a30459fbe0';

-- A colleague whose email is also on an owner record stays a colleague.
update people set doc = jsonb_set(doc, '{contacts}', doc -> 'contacts' || '[{"type": "email", "value": "felix.brandt@arbio.example"}]')
where id = '7744564f62565b04b93a2314';
select is(pg_temp.hook('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a08') ->> 'role', 'central_ops',
  'hook: a colleague''s email wins over an owner record with the same email');

-- Which flats an owner owns -------------------------------------------------------------

select results_eq($$select u.name from units u where u.resource_id in (select private.units_of_owner('7744564f62565b04b93a2314')) order by 1$$,
  $$values ('Lindenhof Balcony 21'::text), ('Lindenhof Garden Flat 02'), ('Lindenhof Loft 31'), ('Lindenhof Studio 11')$$,
  'owner: Lindenhof Grundbesitz owns the four Lindenhof flats, in both buildings');
select results_eq($$select u.name from units u where u.resource_id in (select private.units_of_owner('2fcb089de60880a30459fbe0')) order by 1$$,
  $$values ('Kanalblick Loft'::text), ('Kanalblick Work and Stay')$$,
  'owner: Mehmet Aksoy owns the two Kanalblick flats');
select is((select count(*) from private.units_of_owner('b98583a0916569eacd8924b7'))::int, 0,
  'owner: a colleague''s person id owns nothing');

-- Owner: Frau Weiß -------------------------------------------------------------------------

select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "owner", "person_id": "7744564f62565b04b93a2314"}}');
set local role authenticated;

select results_eq($$select name from owner_flats()$$,
  $$values ('Lindenhof Balcony 21'::text), ('Lindenhof Garden Flat 02'), ('Lindenhof Loft 31'), ('Lindenhof Studio 11')$$,
  'owner: owner_flats() lists her four flats');
select is((select count(*) from units)::int, 0, 'owner: no units directly (door instructions, internal notes)');
select is((select count(*) from properties)::int, 0, 'owner: no properties');
select is((select count(*) from reservations)::int, 0, 'owner: no reservations (guests'' contacts)');
select is((select count(*) from people)::int, 0, 'owner: no people');
select is((select count(*) from cases)::int, 0, 'owner: no cases');
select is((select count(*) from jobs)::int, 0, 'owner: no jobs');
select is((select count(*) from events)::int, 0, 'owner: no events');
select is((select count(*) from messages)::int, 0, 'owner: no messages');
select is((select count(*) from conversations)::int, 0, 'owner: no conversations');
select is((select count(*) from access_codes)::int, 0, 'owner: no access codes');
select is((select count(*) from cleaning_and_repairs)::int, 0, 'owner: no cleaning plan');
select is((select count(*) from rules)::int, 0, 'owner: no playbook');
select is((select count(*) from guest_requests())::int, 0, 'owner: no guest requests');

-- Another owner sees only theirs.
reset role;
select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "owner", "person_id": "2fcb089de60880a30459fbe0"}}');
set local role authenticated;
select results_eq($$select name from owner_flats()$$, $$values ('Kanalblick Loft'::text), ('Kanalblick Work and Stay')$$,
  'owner: another owner sees only their own flats');

-- A guest and an admin are not owners.
reset role;
select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "guest", "reservation_id": "rsv-198d6c3f0eda", "person_id": "7744564f62565b04b93a2314"}}');
set local role authenticated;
select is((select count(*) from owner_flats())::int, 0, 'guest: owner_flats() is empty, even with a person_id');
reset role;
select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "admin", "person_id": "7744564f62565b04b93a2314", "team_id": "6213096e4461829f8814e3d4"}}');
set local role authenticated;
select is((select count(*) from owner_flats())::int, 0, 'admin: owner_flats() is only for owners');

-- Central Ops: Felix -------------------------------------------------------------------------

reset role;
select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "central_ops", "person_id": "b98583a0916569eacd8924b7", "team_id": "d615bfffe2e77d0a4438ee2d"}}');
set local role authenticated;

select is((select count(*) from units)::int, 10, 'central ops: every flat');
select is((select count(*) from reservations)::int, (select reservations from fx), 'central ops: every booking');
select ok((select count(*) from properties) > 0, 'central ops: cities, properties and buildings');
select ok((select count(*) from cleaning_and_repairs) > 0, 'central ops: the cleaning plan');
select is((select count(*) from people)::int, 0, 'central ops: no people');
select is((select count(*) from cases)::int, 0, 'central ops: no cases');
select is((select count(*) from jobs)::int, 0, 'central ops: no jobs');
select is((select count(*) from events)::int, 0, 'central ops: no events');
select is((select count(*) from messages)::int, 0, 'central ops: no messages');
select is((select count(*) from conversations)::int, 0, 'central ops: no conversations');
select is((select count(*) from access_codes)::int, 0, 'central ops: no access codes');
select is((select count(*) from rules)::int, 0, 'central ops: no playbook');
select is((select count(*) from workflows)::int, 0, 'central ops: no workflows');
select is((select count(*) from owner_flats())::int, 0, 'central ops: owner_flats() is only for owners');
select is((select count(*) from notifications)::int, 0, 'central ops: no notifications, only admins read the emails');

-- FinOps: Nadia ------------------------------------------------------------------------------

reset role;
select pg_temp.as_user('{"role": "authenticated", "app_metadata": {"role": "finops", "person_id": "b70a98b6b1274b9dba32e5ec", "team_id": "b21db76907404416e650f22c"}}');
set local role authenticated;

select is((select count(*) from units)::int, 10, 'finops: every flat');
select is((select count(*) from reservations)::int, (select reservations from fx), 'finops: every booking, with its payment state');
select is((select count(*) from properties)::int, 0, 'finops: no properties');
select is((select count(*) from cleaning_and_repairs)::int, 0, 'finops: no cleaning plan');
select is((select count(*) from people)::int, 0, 'finops: no people');
select is((select count(*) from cases)::int, 0, 'finops: no cases');
select is((select count(*) from jobs)::int, 0, 'finops: no jobs');
select is((select count(*) from messages)::int, 0, 'finops: no messages');
select is((select count(*) from access_codes)::int, 0, 'finops: no access codes');
select throws_ok($$insert into reservations select * from reservations limit 1$$, '42501', null, 'finops: reads only, the server writes');

reset role;
select * from finish();
rollback;
