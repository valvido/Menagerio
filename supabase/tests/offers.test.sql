-- Offers: who reads them, one open offer per case, and Central Ops signing in.
-- Run with `npm run test:db` after `npm run db:reset` (needs data/ loaded).
-- Anna rsv-3eeb36b503f1 (Lindenhof Loft 31), Daniel rsv-198d6c3f0eda.
-- Central Ops d615bfffe2e77d0a4438ee2d, Felix Brandt b98583a0916569eacd8924b7.

begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(10);

insert into cases (id, reservation_resource_id, title, guest_title, urgency) values
  ('C-91', 'rsv-3eeb36b503f1', 'Guest asks for another place to stay', 'Heating', 'high'),
  ('C-92', 'rsv-198d6c3f0eda', 'Something else', 'Other', 'low');
insert into jobs (id, kind, title, scope, reservation_resource_id, handed_to_id, urgency, due_at)
values ('J-91', 'move', 'Another place to stay · Lindenhof Loft 31', 'reservation', 'rsv-3eeb36b503f1', 'd615bfffe2e77d0a4438ee2d', 'high', now());
insert into case_jobs values ('C-91', 'J-91');
insert into offers (case_id, job_id, option_id, kind, nights_from, nights_to, title, details, answer_by)
values ('C-91', 'J-91', 'hotel', 'hotel', '2026-11-28', '2026-11-29', 'A hotel nearby for tonight', 'We book and pay a hotel room.', now() + interval '1 hour');

select throws_ok(
  $$insert into offers (case_id, job_id, option_id, kind, nights_from, nights_to, amount_eur, title, details, answer_by)
    values ('C-91', 'J-91', 'refund', 'refund', '2026-11-28', '2026-11-29', 118, 'Cancel', 'Refund', now() + interval '1 hour')$$,
  '23505', null, 'one option at a time: a second open offer on a case is refused');
select throws_ok(
  $$insert into offers (case_id, job_id, option_id, kind, nights_from, nights_to, title, details, answer_by)
    values ('C-91', 'J-91', 'move', 'move', '2026-11-29', '2026-12-01', 'Move', 'Move', now())$$,
  '23514', null, 'a move offer names the flat');
select throws_ok(
  $$update offers set status = 'accepted' where case_id = 'C-91'$$,
  '23514', null, 'an answered offer has the time it was answered');

insert into offers (case_id, job_id, option_id, kind, unit_resource_id, nights_from, nights_to, title, details, status, answered_at, answer_by)
values ('C-92', 'J-91', 'move-unt-6afae923ccc8', 'move', 'unt-6afae923ccc8', '2026-11-29', '2026-12-01', 'Move', 'Move', 'accepted', now(), now());
select throws_ok(
  $$insert into offers (case_id, job_id, option_id, kind, unit_resource_id, nights_from, nights_to, title, details, answer_by)
    values ('C-92', 'J-91', 'move-unt-6afae923ccc8', 'move', 'unt-6afae923ccc8', '2026-11-30', '2026-12-02', 'Move', 'Move', now() + interval '1 hour')$$,
  '23P01', null, 'a flat held by another guest''s offer for an overlapping night cannot be offered again');

create function pg_temp.as_user(claims jsonb) returns void language sql as $$
  select set_config('request.jwt.claims', claims::text, true);
$$;

select pg_temp.as_user(jsonb_build_object('role', 'authenticated', 'app_metadata', jsonb_build_object('role', 'guest', 'reservation_id', 'rsv-3eeb36b503f1')));
set local role authenticated;
select is((select count(*) from offers)::int, 1, 'guest: reads the offer on their own request');
select throws_ok($$update offers set status = 'declined', answered_at = now()$$, '42501', null, 'guest: cannot answer by writing the table');

select pg_temp.as_user(jsonb_build_object('role', 'authenticated', 'app_metadata', jsonb_build_object('role', 'guest', 'reservation_id', 'rsv-198d6c3f0eda')));
select is((select count(*) from offers where case_id = 'C-91')::int, 0, 'guest: never another guest''s offer');

select pg_temp.as_user(jsonb_build_object('role', 'authenticated', 'app_metadata', jsonb_build_object('role', 'management', 'person_id', 'ee1603d1d91df0af67ac0065', 'team_id', '9b16942684b928b98f33f5f4')));
select is((select count(*) from offers)::int, 0, 'management: no offers');

select pg_temp.as_user(jsonb_build_object('role', 'authenticated', 'app_metadata', jsonb_build_object('role', 'admin', 'person_id', 'b98583a0916569eacd8924b7', 'team_id', 'd615bfffe2e77d0a4438ee2d')));
select is((select count(*) from offers)::int, 2, 'admin (Central Ops): reads every offer');

reset role;
select is(
  private.custom_access_token_hook(jsonb_build_object('user_id', '5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a08',
    'claims', jsonb_build_object('app_metadata', '{}'::jsonb))) -> 'claims' -> 'app_metadata',
  jsonb_build_object('role', 'admin', 'person_id', 'b98583a0916569eacd8924b7', 'team_id', 'd615bfffe2e77d0a4438ee2d'),
  'hook: Felix in Central Ops signs in to the admin dashboard');

select * from finish();
rollback;
