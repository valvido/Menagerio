-- Arbio's systems data, mirrored from the hackathon data pack (data/data/*.json).
--
-- Each table keeps the full original record in `doc` and copies into columns
-- only the fields we join or filter on. Column names follow the source fields.
-- Our own tables (cases, tickets, workflows) come in later migrations.
--
-- Access: new tables give the API roles no read or write rights by default. The
-- server's service_role gets them below; anon and authenticated get theirs
-- later, together with row-level security policies. RLS is on from the start.

-- City → property → building, linked by pms_id.
create table properties (
  resource_id   text primary key,
  layer         text not null check (layer in ('city', 'property', 'building')),
  pms_id        text not null unique,
  parent_pms_id text references properties (pms_id),
  id_reference  text not null,
  doc           jsonb not null
);

create table units (
  resource_id   text primary key,
  pms_id        text not null unique,
  parent_pms_id text not null references properties (pms_id),
  id_reference  text not null unique, -- listing id, e.g. LST-7301
  name          text not null,        -- profile.name
  doc           jsonb not null
);

-- Teams, colleagues, cleaners, technicians, owners.
create table people (
  id        text primary key, -- _id
  type      text not null,    -- Team, Employee, Cleaner, Technician, Owner, System, Tool
  name      text not null,
  parent_id text references people (id),
  status    text not null,
  doc       jsonb not null
);

create table reservations (
  resource_id            text primary key,
  unit_resource_id       text not null references units (resource_id),
  external_id            text not null unique,
  channel_name           text not null,
  channel_reservation_id text not null,
  lifecycle_state        text not null,
  payment_state          text not null,
  arrival_date           date not null,
  departure_date         date not null,
  guest_full_name        text not null,
  guest_last_name        text not null,
  doc                    jsonb not null
);
create index on reservations (unit_resource_id, arrival_date);

create table conversations (
  id                      uuid primary key,
  reservation_resource_id text not null references reservations (resource_id),
  type                    text not null,
  has_unread_messages     boolean not null,
  latest_activity_at      timestamptz not null,
  doc                     jsonb not null -- includes messages[]
);
create index on conversations (reservation_resource_id);

-- The plan cleaners and technicians work from.
create table cleaning_and_repairs (
  job_id                  bigint primary key,
  unit_resource_id        text not null references units (resource_id),
  reservation_resource_id text references reservations (resource_id),
  department              text not null check (department in ('housekeeping', 'maintenance')),
  status                  text not null,
  scheduled_date          date,
  doc                     jsonb not null
);
create index on cleaning_and_repairs (unit_resource_id, scheduled_date);

create table smart_locks (
  resource_id   text primary key,
  provider      text not null,
  name          text not null,
  status        text not null,
  battery_level int,
  doc           jsonb not null
);

create table access_codes (
  resource_id             text primary key,
  smart_lock_resource_id  text not null references smart_locks (resource_id),
  reservation_resource_id text not null references reservations (resource_id),
  status                  text not null,
  valid_from              timestamptz not null,
  valid_until             timestamptz not null,
  doc                     jsonb not null
);
create index on access_codes (reservation_resource_id);

-- Notes written by the team; some are out of date.
create table knowledge (
  resource_id text primary key,
  status      text not null,
  ai_eligible boolean not null,
  title       text not null, -- latestRevision.title
  doc         jsonb not null
);

-- The shared ops mailbox. Not linked by id: emails name places and people in plain text.
create table emails (
  id          uuid primary key,
  received_at timestamptz not null,
  mailbox     text not null,
  subject     text not null,
  doc         jsonb not null
);

alter table properties           enable row level security;
alter table units                enable row level security;
alter table people               enable row level security;
alter table reservations         enable row level security;
alter table conversations        enable row level security;
alter table cleaning_and_repairs enable row level security;
alter table smart_locks          enable row level security;
alter table access_codes         enable row level security;
alter table knowledge            enable row level security;
alter table emails               enable row level security;

grant select, insert, update, delete on
  properties, units, people, reservations, conversations,
  cleaning_and_repairs, smart_locks, access_codes, knowledge, emails
to service_role;
