-- Live assist (package 15): a guest on a voice call with a colleague from
-- Guest Communication, while the agent listens and helps the colleague.
--
-- A call rings when a guest who talks to the agent by voice asks for a person;
-- a colleague answers it in Live assist and holds the conversation from then
-- on. What each side says is a line of the call: the guest's words with their
-- English translation, the colleague's words with what the guest hears in her
-- language. The words also reach the case's conversation through casework.
--
-- Access: admins read, only our server writes (service_role).

-- ringing: waiting for a colleague · live: a colleague answered · ended
create type call_status as enum ('ringing', 'live', 'ended');

create table calls (
  id                      uuid primary key default gen_random_uuid(),
  case_id                 text not null references cases (id) on delete cascade,
  reservation_resource_id text not null references reservations (resource_id),
  status                  call_status not null default 'ringing',
  colleague_id            text references people (id),       -- who answered
  guest_language          text not null default 'en' check (guest_language ~ '^[a-z]{2,3}$'),
  rang_at                 timestamptz not null,
  answered_at             timestamptz,
  ended_at                timestamptz,
  summary                 text,                               -- written when the call ends
  constraint calls_answered check (status <> 'live' or (colleague_id is not null and answered_at is not null)),
  constraint calls_ended check ((status = 'ended') = (ended_at is not null))
);
-- One call at a time per case.
create unique index calls_one_open_per_case on calls (case_id) where status <> 'ended';
create index on calls (reservation_resource_id) where status <> 'ended';

create table call_lines (
  id        uuid primary key default gen_random_uuid(),
  call_id   uuid not null references calls (id) on delete cascade,
  event_id  text not null unique,                             -- the turn's id: a retried turn adds no second line
  speaker   text not null check (speaker in ('guest', 'colleague')),
  said      text not null check (length(said) between 1 and 4000), -- as spoken
  english   text,                                             -- what the colleague reads
  for_guest text,                                             -- colleague lines: what the guest hears, in her language
  at        timestamptz not null
);
create index on call_lines (call_id, at);

alter table calls      enable row level security;
alter table call_lines enable row level security;
create policy "admin reads" on calls      for select to authenticated using ((select private.is_admin()));
create policy "admin reads" on call_lines for select to authenticated using ((select private.is_admin()));

alter publication supabase_realtime add table calls, call_lines;
