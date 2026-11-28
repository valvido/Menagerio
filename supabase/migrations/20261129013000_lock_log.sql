-- The lock log (package 17): what the locks of a stay reported, and every
-- remote opening the agent tried, in time order. Casework writes it from the
-- device reports (a code used at the gate, the apartment lock not answering)
-- and from the door tools (opened remotely, or the lock did not answer).
--
-- The agent reads it to say what the locks did before it acts ("Gate ✓ 23:41 ·
-- House door ✓ 23:44 · Apartment door not reachable 23:46"); the guest's Your
-- stay shows from it where they are at arrival (at the gate, at the door, door
-- opened).
--
-- Access: admins read everything; a guest reads the rows of their own
-- reservation (their own codes and doors, nothing of other guests'); only our
-- server writes, and rows are never changed.

create table lock_log (
  id                      bigint generated always as identity primary key,
  lock_id                 text not null references smart_locks (resource_id),
  -- The stay whose code or door it was; null when the lock serves no stay now.
  reservation_resource_id text references reservations (resource_id),
  -- code_used, battery_critical, unreachable: the lock reported it.
  -- opened_remotely, remote_failed: the agent opened it, or the lock did not answer.
  report                  text not null check (report in ('code_used', 'battery_critical', 'unreachable', 'opened_remotely', 'remote_failed')),
  battery                 smallint check (battery between 0 and 100),
  occurred_at             timestamptz not null
);
create index on lock_log (reservation_resource_id, occurred_at);
create index on lock_log (lock_id, occurred_at);

alter table lock_log enable row level security;
create policy "admin all, guest own stay" on lock_log for select to authenticated using (
  (select private.is_admin())
  or reservation_resource_id = (select private.guest_reservation_id())
);

grant select on lock_log to authenticated;
grant select, insert on lock_log to service_role; -- append-only

alter publication supabase_realtime add table lock_log;

