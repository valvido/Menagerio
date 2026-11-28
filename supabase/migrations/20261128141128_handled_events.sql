-- Idempotency for incoming events (decision D1), and no surprise rights on
-- tables created later (decision D5).

-- Handled events ----------------------------------------------------------------
--
-- Every change to a case comes in as an event with its own id (CaseEvent.id in
-- src/domain/events), chosen by whoever sends it. casework.handle records that
-- id here first, in the same transaction as everything the event changes:
--
--   insert into handled_events (actor, id, type) values ($1, $2, $3)
--   on conflict (actor, id) do nothing
--   returning id;
--
-- No row back: this sender's event was handled before (a retry, a double
-- click, a replayed webhook), so casework changes nothing and answers with the
-- stored outcome. A second copy arriving while the first is still running
-- waits on the primary key until the first commits, then gets no row. If the
-- first rolls back, the second goes ahead. Only the server reads or writes it.
--
-- Ids are scoped by actor, the sender as our server knows it from the session
-- (guest:<reservation id>, colleague:<person id>, system…): a sender who reuses
-- someone else's id neither blocks their event nor reads its stored outcome.

create table handled_events (
  actor      text not null check (actor ~ '^[a-z]+(:[A-Za-z0-9._-]+)?$'),  -- e.g. guest:rsv-3eeb36b503f1
  id         text not null check (id ~ '^[A-Za-z0-9._:-]{1,200}$'),
  type       text not null check (type ~ '^[a-z]+\.[a-zA-Z]+$'),         -- e.g. guest.said, job.changed
  outcome    jsonb,                                                        -- what casework answered, for a retry
  handled_at timestamptz not null default now(),
  primary key (actor, id)
);
create index on handled_events (handled_at);

alter table handled_events enable row level security; -- no policies: server only
revoke all on handled_events from anon, authenticated;
grant select, insert, update on handled_events to service_role; -- update: fill in outcome

-- Default privileges -------------------------------------------------------------
--
-- Tables and sequences our migrations create in public used to give anon and
-- authenticated truncate, references, trigger and maintain (tables) and update
-- (sequences). From here on they give nothing: every migration grants exactly
-- what each role needs, as app_foundation does.

alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;

-- Decision options ----------------------------------------------------------------

comment on column jobs.decision_options is
  'The options the agent prepared, as a JSON array in the shape of DecisionOption in src/domain/events: '
  '[{"id": "today", "label": "Book today, weekend surcharge", "costEur": 180, '
  '"when": "2026-11-28T16:00:00+01:00", "needsOwnerConsent": false}]. decision holds the chosen id.';
