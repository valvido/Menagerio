-- Building management (package 22): the emergency email to a building's
-- Hausverwaltung and its answer through a reply form without login.
--
-- The agent drafts the email when a problem is the building's (several flats
-- without heating); Property Management edits and sends it. The email carries
-- a link with a one-time token: only its hash is stored, with an expiry, and
-- the first answer uses it up. The answer goes to the cases as an event
-- (partner.reported, through casework.handle).
--
-- Only our server writes. Staff read the emails, but never the token hash.

-- Who runs a building or a property: Arbio's data has no building management,
-- so seed_app.sql adds them. A building's own row wins over its property's.
create table building_contacts (
  place_resource_id text primary key,             -- a building (bld-…) or property (prp-…)
  name              text not null,                -- "Hausverwaltung Lindenhof"
  email             text not null check (email ~ '^[^@\s]+@[^@\s]+$'),
  emergency_phone   text
);

create type building_email_status as enum ('draft', 'sent', 'answered');
create type building_reply_status as enum ('on_it_today', 'planned', 'not_the_building', 'back_on');

create table building_emails (
  id                  uuid primary key default gen_random_uuid(),
  place_resource_id   text not null,               -- the building the problem is in
  job_id              text references jobs (id),   -- the building job it belongs to, if any
  case_ids            text[] not null default '{}', -- the guests' cases it concerns; each is told the answer
  to_name             text not null,
  to_address          text not null,
  facts               jsonb not null,              -- what, since, flats, found, guests, our call: German, as drafted or edited
  subject             text,                        -- as sent
  body                text,                        -- as sent, without the reply link
  status              building_email_status not null default 'draft',
  drafted_at          timestamptz not null default now(),
  sent_at             timestamptz,
  sent_by_id          text references people (id),
  token_hash          text unique,                 -- sha256 of the reply token, hex
  token_expires_at    timestamptz,
  answered_at         timestamptz,
  reply_status        building_reply_status,
  reply_back_on       timestamptz,
  reply_company       text,
  reply_name          text,
  reply_note          text,
  constraint building_emails_sent check ((status = 'draft') = (sent_at is null) and (sent_at is null) = (sent_by_id is null)),
  constraint building_emails_token check ((status = 'draft') = (token_hash is null) and (token_hash is null) = (token_expires_at is null)),
  constraint building_emails_answered check (
    (status = 'answered') = (answered_at is not null)
    and (answered_at is null) = (reply_status is null)
    and (answered_at is null) = (reply_name is null)
  ),
  constraint building_emails_planned check (reply_status is distinct from 'planned' or reply_back_on is not null)
);
-- One open draft per building: a second guest's report updates the same draft.
create unique index building_emails_one_draft on building_emails (place_resource_id) where status = 'draft';
create index on building_emails (job_id) where job_id is not null;
create index on building_emails using gin (case_ids);

alter table building_contacts enable row level security;
alter table building_emails enable row level security;

create policy "staff reads" on building_contacts for select to authenticated using ((select private.is_staff()));
create policy "staff reads" on building_emails   for select to authenticated using ((select private.is_staff()));

-- Staff read every column but the token hash. Only the server writes.
grant select on building_contacts to authenticated;
grant select (id, place_resource_id, job_id, case_ids, to_name, to_address, facts, subject, body, status, drafted_at, sent_at,
              sent_by_id, token_expires_at, answered_at, reply_status, reply_back_on, reply_company, reply_name, reply_note)
  on building_emails to authenticated;
grant select, insert, update, delete on building_contacts, building_emails to service_role;
