-- Parking: the garage space of a unit, held for a guest and booked once paid
-- (data/HOW_WE_WORK.md, process 4; S05, S14). Words follow GLOSSARY.md.
--
-- Arbio's data has no parking calendar: the space is named on the unit
-- (profile.facilities.parking), its price is the property's "Garage space"
-- fee, and a booking that bought it carries a "Garage space" extra. This
-- table is the calendar the agent writes:
--
--   held      the guest said yes; the space is theirs until expires_at while
--             the payment link (a FinOps payment, money_items) is open
--   booked    FinOps marked the payment done: only now does the guest get the
--             garage instructions
--   released  not paid in time (after one reminder at remind_at)
--
-- A space is never held or booked twice for one night (exclusion below).
--
-- Access: only our server writes (service_role). Admins read every row;
-- nobody else reads any. The guest hears about their hold in the chat.

create type parking_status as enum ('held', 'booked', 'released');

create table parking_holds (
  id                      uuid primary key default gen_random_uuid(),
  reservation_resource_id text not null references reservations (resource_id),
  unit_resource_id        text not null references units (resource_id),  -- the unit the space belongs to
  space                   text not null check (char_length(space) between 1 and 200), -- "Garage space no. 17"
  nights_from             date not null,                                 -- the first night
  nights_to               date not null,                                 -- the morning after the last night
  status                  parking_status not null default 'held',
  amount_eur              numeric(10, 2) not null check (amount_eur >= 0),
  case_id                 text not null references cases (id),           -- the guest's request
  money_item_id           text unique references money_items (id),       -- the payment FinOps marks done
  held_at                 timestamptz not null,
  remind_at               timestamptz not null,                          -- the reminder to pay goes out
  expires_at              timestamptz not null,                          -- not paid by then: released
  reminded_at             timestamptz,
  booked_at               timestamptz,
  released_at             timestamptz,
  constraint parking_holds_nights check (nights_to > nights_from),
  constraint parking_holds_times check (held_at <= remind_at and remind_at <= expires_at),
  constraint parking_holds_booked check ((status = 'booked') = (booked_at is not null)),
  constraint parking_holds_released check ((status = 'released') = (released_at is not null))
);
create index on parking_holds (reservation_resource_id);
create index on parking_holds (case_id);
create index on parking_holds (expires_at) where status = 'held';
-- One car per space and night: a space held or booked is never held for another stay on the same night.
alter table parking_holds add constraint parking_holds_one_per_night exclude using gist (
  unit_resource_id with =,
  space with =,
  daterange(nights_from, nights_to) with &&
) where (status in ('held', 'booked'));

alter table parking_holds enable row level security;

revoke all on parking_holds from anon, authenticated;
grant select, insert, update on parking_holds to service_role;
grant select on parking_holds to authenticated;

create policy "admins read" on parking_holds for select to authenticated
  using ((select private.app_role()) = 'admin');

-- The payment for a held space is a FinOps payment that belongs to the guest's
-- case (source_key 'parking:<hold id>'). Every other payment and invoice still
-- comes from the bookings, with no case, job or requester.
alter table money_items drop constraint money_items_from_bookings;
alter table money_items add constraint money_items_from_bookings check (
  kind not in ('payment', 'invoice')
  or (requested_by_id is null and job_id is null and (case_id is null or (kind = 'payment' and source_key like 'parking:%')))
);
