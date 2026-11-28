-- The night phone (package 16): from 23:00 to 07:00 one colleague of Guest
-- Communication takes the guests' calls, and hands the night to the day shift
-- at 07:00.
--
-- calls.routed_to_id: a call that rings at night goes to the night phone.
-- shift_handovers: the morning handover, one line per case (solved,
-- contained or open) plus the night log; the day team confirms it owns each case.
--
-- Access: admins read, only our server writes (service_role).

alter table calls add column routed_to_id text references people (id); -- the night phone, for a call that rang at night

create table shift_handovers (
  id          uuid primary key default gen_random_uuid(),
  shift_start timestamptz not null unique,                 -- one handover per night (23:00)
  from_id     text not null references people (id),        -- the night colleague
  to_id       text not null references people (id),        -- the day shift
  log         jsonb not null default '{}',                 -- calls taken, calls to building management, updates to guests
  handed_at   timestamptz not null
);

create table shift_handover_cases (
  handover_id     uuid not null references shift_handovers (id) on delete cascade,
  case_id         text not null references cases (id) on delete cascade,
  mark            text not null check (mark in ('solved', 'contained', 'open')),
  line            text not null check (length(line) between 1 and 1000),
  confirmed_by_id text references people (id),             -- the day colleague who owns it now
  confirmed_at    timestamptz,
  primary key (handover_id, case_id),
  constraint shift_handover_cases_confirmed check ((confirmed_by_id is null) = (confirmed_at is null))
);

alter table shift_handovers      enable row level security;
alter table shift_handover_cases enable row level security;
create policy "admin reads" on shift_handovers      for select to authenticated using ((select private.is_admin()));
create policy "admin reads" on shift_handover_cases for select to authenticated using ((select private.is_admin()));

grant select on shift_handovers, shift_handover_cases to authenticated;
grant select, insert, update, delete on shift_handovers, shift_handover_cases to service_role;

alter publication supabase_realtime add table shift_handovers, shift_handover_cases;
