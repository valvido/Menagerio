-- Moves and offers: another place for the guest to stay (S01 13:30 "book us a
-- hotel for tonight", 17:10 "move to another apartment or money back";
-- data/HOW_WE_WORK.md §10). Words follow GLOSSARY.md (Move, Offer).
--
-- A move job is a decision for Central Ops (calendars, availability, moves),
-- with the options the agent prepared in code: a free flat (same building
-- first), a hotel up to a price cap, or cancelling the remaining nights with a
-- refund. Central Ops chooses one, and that one becomes the guest's offer: one
-- option at a time, yes or no. While the guest has not answered, the job waits
-- for the guest. No answer is not a yes: an offer that runs out changes nothing.
-- A refund the guest accepts is handed to Guest Experience.
--
-- Central Ops colleagues (Felix Brandt) sign in to the admin dashboard.

-- Values ---------------------------------------------------------------------------

alter type job_kind add value 'move';
-- The job waits for the guest's yes or no to the offer made from its decision.
alter type job_waiting_for add value 'guest';

create type offer_kind as enum ('move', 'hotel', 'refund');
-- open: waiting for the guest · accepted, declined: the guest answered · expired: no answer in time
-- withdrawn: the move job was cancelled or closed while the guest had the offer
create type offer_status as enum ('open', 'accepted', 'declined', 'expired', 'withdrawn');

-- For the exclusion constraint below: one flat, overlapping nights.
create extension if not exists btree_gist with schema extensions;

-- Offers: the one option a guest is asked to say yes or no to -----------------------
--
-- Every text column is written for the guest: guests read their own offers
-- whole. What the offer costs Arbio stays on the job's decision options.

create table offers (
  id               uuid primary key default gen_random_uuid(),
  case_id          text not null references cases (id),
  job_id           text not null references jobs (id),
  option_id        text not null,                      -- the decision option it was made from
  kind             offer_kind not null,
  unit_resource_id text references units (resource_id), -- the flat the guest moves to (move only)
  nights_from      date not null,                      -- the first night it covers
  nights_to        date not null,                      -- the morning after the last night
  amount_eur       numeric(10, 2) check (amount_eur is null or amount_eur >= 0), -- refund only: what the guest gets back
  title            text not null,
  details          text not null,
  downgrade        text,                               -- said plainly, e.g. "It is a studio, smaller than your apartment."
  status           offer_status not null default 'open',
  answer_by        timestamptz not null,
  answered_at      timestamptz,
  created_at       timestamptz not null default now(),
  constraint offers_nights check (nights_to > nights_from),
  constraint offers_move_unit check ((kind = 'move') = (unit_resource_id is not null)),
  constraint offers_refund_amount check ((kind = 'refund') = (amount_eur is not null)),
  constraint offers_answered check ((status in ('accepted', 'declined')) = (answered_at is not null))
);
-- One option at a time: a case has at most one open offer.
create unique index offers_one_open_per_case on offers (case_id) where status = 'open';
create index on offers (job_id);
create index on offers (answer_by) where status = 'open';
-- A flat offered or accepted is held for those nights: never offered to two guests for the same night.
alter table offers add constraint offers_flat_held exclude using gist (
  unit_resource_id with =,
  daterange(nights_from, nights_to) with &&
) where (unit_resource_id is not null and status in ('open', 'accepted'));

alter table offers enable row level security;

create policy "admin reads all, guest reads own" on offers for select to authenticated using (
  (select private.is_admin())
  or case_id in (select private.guest_case_ids())
);

revoke all on offers from anon, authenticated;
grant select on offers to authenticated;
grant select, insert, update on offers to service_role;

alter publication supabase_realtime add table offers;

-- Central Ops signs in to the admin dashboard -----------------------------------------
--
-- Same hook as app_foundation, with central_ops among the admin teams.

create or replace function private.custom_access_token_hook(event jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  meta      jsonb := coalesce(event -> 'claims' -> 'app_metadata', '{}')
                       - 'role' - 'person_id' - 'team_id' - 'reservation_id';
  old_meta  jsonb := coalesce(event -> 'claims' -> 'app_metadata', '{}');
  anonymous boolean := coalesce((event -> 'claims' ->> 'is_anonymous')::boolean, false);
  email     text;
  staff     record;
begin
  if anonymous then
    if old_meta ->> 'role' = 'guest' and old_meta ? 'reservation_id' then
      meta := meta || jsonb_build_object('role', 'guest', 'reservation_id', old_meta ->> 'reservation_id');
    end if;
  else
    select lower(u.email) into email
    from auth.users u
    where u.id = (event ->> 'user_id')::uuid and u.email_confirmed_at is not null;

    select e.id as person_id, t.id as team_id, t.name as team_name into staff
    from public.people e
    join public.people t on t.id = e.parent_id and t.type = 'Team'
    where email is not null
      and e.type = 'Employee' and e.status = 'active'
      and exists (
        select 1 from jsonb_array_elements(coalesce(e.doc -> 'contacts', '[]')) c
        where c ->> 'type' = 'email' and lower(c ->> 'value') = email
      )
    limit 1;

    if staff.team_name in ('guest_comm_de_at', 'guest_experience', 'central_ops') then
      meta := meta || jsonb_build_object('role', 'admin', 'person_id', staff.person_id, 'team_id', staff.team_id);
    elsif staff.team_name in ('property_management_de', 'property_management_at') then
      meta := meta || jsonb_build_object('role', 'management', 'person_id', staff.person_id, 'team_id', staff.team_id);
    end if;
  end if;

  return jsonb_set(event, '{claims,app_metadata}', meta);
end
$$;
