-- The FinOps desk (plan package 20): the money things Nadia closes, one row each.
--
--   payment        a booking not charged yet, partly paid or pending
--   refund         money back to a guest, approved by Guest Experience
--   deposit_claim  damage after a stay, with photos and a quote (cleaning report)
--   invoice        a booking billed to a company
--
-- Where rows come from:
--   payment, invoice       follow Arbio's bookings: a trigger on reservations
--                          adds them, and closes an open payment once the
--                          booking is paid (or cancelled).
--   refund, deposit_claim  a money.requested event to casework, sent by Guest
--                          Experience (refund) or Property Management (deposit
--                          claim from a cleaning report), or casework's own
--                          requestMoney() inside another event's handler.
-- Closing: a money.done event from FinOps; casework sets done_at and done_by.
--
-- Access: only our server writes (service_role). FinOps and admins read every
-- row; nobody else reads any.

create type money_kind as enum ('payment', 'refund', 'deposit_claim', 'invoice');
create type money_status as enum ('open', 'done');

create sequence money_number_seq start 1001;

create table money_items (
  id                      text primary key default 'M-' || nextval('money_number_seq'),
  kind                    money_kind not null,
  status                  money_status not null default 'open',
  reservation_resource_id text not null references reservations (resource_id),
  amount_eur              numeric(10, 2) not null check (amount_eur >= 0),
  reason                  text not null check (char_length(reason) between 1 and 500), -- "2 nights, heating off"
  details                 text check (char_length(details) <= 4000),                    -- deposit claim: what was damaged
  photo_paths             text[] not null default '{}',                                  -- deposit claim: the cleaner's photos
  company                 text,                                                          -- invoice: who is billed
  case_id                 text references cases (id),                                    -- the case it serves, if any
  job_id                  text references jobs (id),                                     -- the job it came from, if any
  requested_by_id         text references people (id),                                   -- who approved or asked: Priya, a PM colleague
  due_on                  date,                                                          -- payment: arrival; invoice: departure
  source_key              text unique,                                                   -- one row per source: 'payment:rsv-…', 'refund:J-5120'
  created_at              timestamptz not null default now(),
  done_at                 timestamptz,
  done_by_id              text references people (id),                                   -- null: closed by the booking system
  done_note               text check (char_length(done_note) <= 500),
  constraint money_items_done check ((status = 'done') = (done_at is not null)),
  constraint money_items_from_bookings check (
    kind not in ('payment', 'invoice') or (requested_by_id is null and case_id is null and job_id is null)
  ),
  constraint money_items_photos check (kind = 'deposit_claim' or photo_paths = '{}'),
  constraint money_items_company check ((kind = 'invoice') = (company is not null))
);
create index on money_items (kind, status, due_on);
create index on money_items (case_id) where case_id is not null;

alter table money_items enable row level security;

grant select, insert, update on money_items to service_role;
grant usage on sequence money_number_seq to service_role;
grant select on money_items to authenticated;

create policy "finops and admins read" on money_items for select to authenticated
  using ((select private.app_role()) in ('finops', 'admin'));

-- Payments and invoices follow the bookings --------------------------------------------

-- A booking not charged yet, partly paid or pending is a payment to chase,
-- unless it was cancelled. A booking with an invoice address is an invoice.
create function private.money_from_reservation() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  owed    numeric := coalesce((new.doc ->> 'totalPrice')::numeric, 0) - coalesce((new.doc ->> 'totalPaid')::numeric, 0);
  company text := nullif(trim(new.doc -> 'operationalData' ->> 'invoiceTo'), '');
begin
  if new.payment_state in ('awaiting_charge', 'partially_paid', 'pending') and new.lifecycle_state <> 'cancelled' then
    insert into public.money_items (kind, reservation_resource_id, amount_eur, reason, due_on, source_key)
    values ('payment', new.resource_id, greatest(owed, 0), new.payment_state, new.arrival_date, 'payment:' || new.resource_id)
    on conflict (source_key) do update
      set amount_eur = excluded.amount_eur, reason = excluded.reason, due_on = excluded.due_on
      where public.money_items.status = 'open';
  else
    update public.money_items
    set status = 'done', done_at = now(), done_note = 'Booking is ' || new.payment_state
    where source_key = 'payment:' || new.resource_id and status = 'open';
  end if;

  if company is not null then
    insert into public.money_items (kind, reservation_resource_id, amount_eur, reason, company, due_on, source_key)
    values ('invoice', new.resource_id, coalesce((new.doc ->> 'totalPrice')::numeric, 0), 'Company invoice',
            company, new.departure_date, 'invoice:' || new.resource_id)
    on conflict (source_key) do nothing;
  end if;
  return null;
end
$$;

create trigger money_from_reservation
  after insert or update of payment_state, lifecycle_state, doc on reservations
  for each row execute function private.money_from_reservation();

-- Bookings already there (a reset loads them after the migrations; this covers a migrated database).
update reservations set payment_state = payment_state;

-- Live updates for the desk; each subscriber gets only the rows it may read.
alter publication supabase_realtime add table money_items;
