-- The Guest Experience desk (plan package 18, design/screens/GX-Desk): guests
-- waiting for a compensation decision, and what Priya decided.
--
-- A request is written by casework when the agent (or Guest Communication)
-- hands a case to Guest Experience: the reason, what the guest asks, and the
-- facts the decision rests on (how bad, how long, our miss). The options and
-- the limits are not stored: src/domain/compensation works them out from these
-- facts and the stay, on the desk and again on the server when someone decides.
--
-- Deciding (a compensation.decided event) stores the chosen option and the
-- message sent to the guest; a refund also becomes a money_items row for FinOps.
--
-- Access: only our server writes (service_role). Admins (Guest Communication,
-- Guest Experience) read every row; nobody else reads any.

create type compensation_reason as enum ('promise_not_kept', 'left_flat', 'asks_back', 'after_fix');
create type compensation_status as enum ('waiting', 'decided');
create type compensation_kind as enum ('refund', 'voucher');

create table compensation_requests (
  id                      uuid primary key default gen_random_uuid(),
  case_id                 text not null references cases (id),
  reservation_resource_id text not null references reservations (resource_id),
  reason                  compensation_reason not null,
  asks                    text not null check (char_length(asks) between 1 and 300),  -- "40% back", "Hotel 148 € + last night"
  asked_percent           numeric(5, 2) check (asked_percent > 0 and asked_percent <= 100),
  asked_eur               numeric(10, 2) check (asked_eur > 0),
  problem                 text not null check (char_length(problem) between 1 and 200), -- "No heat"
  core_function           boolean not null,                                            -- heating, water, a bed, a way in
  nights_affected         integer not null check (nights_affected between 0 and 365),
  fixed_at                timestamptz,                                                 -- null: not fixed yet
  our_miss                text check (char_length(our_miss) <= 300),                   -- "No follow-up"
  asked_by_kind           actor_kind not null,                                         -- the agent or a colleague
  asked_by_id             text references people (id),
  status                  compensation_status not null default 'waiting',
  option_id               text check (option_id in ('nights', 'asked', 'voucher')),
  kind                    compensation_kind,
  amount_eur              numeric(10, 2) check (amount_eur > 0),
  message                 text check (char_length(message) between 1 and 2000),       -- what the guest got in the chat
  money_item_id           text references money_items (id),                            -- the refund for FinOps
  decided_by_id           text references people (id),
  decided_at              timestamptz,
  created_at              timestamptz not null default now(),
  constraint compensation_requests_asked_one check (asked_percent is null or asked_eur is null),
  constraint compensation_requests_decided check (
    (status = 'decided') = (decided_at is not null and option_id is not null and kind is not null and amount_eur is not null and message is not null)
  ),
  constraint compensation_requests_refund_to_finops check (status = 'waiting' or (kind = 'refund') = (money_item_id is not null))
);
-- One request waiting per case: asking again while one waits changes nothing.
create unique index compensation_requests_one_waiting on compensation_requests (case_id) where status = 'waiting';
create index on compensation_requests (status, created_at);

alter table compensation_requests enable row level security;

grant select, insert, update on compensation_requests to service_role;
grant select on compensation_requests to authenticated;

create policy "admins read" on compensation_requests for select to authenticated
  using ((select private.app_role()) = 'admin');

-- Live updates for the desk.
alter publication supabase_realtime add table compensation_requests;
