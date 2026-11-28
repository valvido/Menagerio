-- The Owner app (plan package 21): a flat's owner answers a consent request in
-- writing on their phone, and sees what happens in their flats this month.
--
-- Writes go through the server like every write: the owner sends an
-- owner.answered event, casework records it on the job (owner_choice,
-- owner_signed_as, owner_call_asked_at) and writes the timeline with the owner
-- as actor. Reads stay narrow: owners still read no table directly, only the
-- four functions below, each limited to private.owner_unit_ids().

-- An owner is an actor on the timeline ---------------------------------------------

alter type actor_kind add value if not exists 'owner';

-- The new value cannot be used in this transaction: compare as text.
alter table events drop constraint events_actor_person;
alter table events add constraint events_actor_person
  check ((actor_kind::text in ('colleague', 'partner', 'owner')) = (actor_person_id is not null));

-- An owner never writes to a guest: their answers are events, never messages.
alter table messages add constraint messages_not_owner check (author_kind::text <> 'owner');

-- The owner's answer on the job ----------------------------------------------------

alter table jobs
  -- The option the owner chose in writing. Property Management choosing it
  -- goes ahead without asking again. Null: no choice (yet).
  add column owner_choice        text,
  -- The name the owner signed with ("I agree in writing").
  add column owner_signed_as     text check (char_length(owner_signed_as) between 1 and 200),
  -- The owner asked Property Management to call before deciding.
  add column owner_call_asked_at timestamptz,
  add constraint jobs_owner_choice check (
    owner_choice is null or decision_options @> jsonb_build_array(jsonb_build_object('id', owner_choice))
  ),
  add constraint jobs_owner_signed check (
    (owner_choice is null and owner_call_asked_at is null) or owner_signed_as is not null
  );

comment on column jobs.owner_choice is
  'The decision option the owner chose in writing (owner.answered). Choosing it needs no further consent.';

-- What the owner reads ---------------------------------------------------------------

-- The owner's flat a job is about: the unit it covers, or the unit of the stay
-- it covers. Building-wide jobs have none (no consent is asked on them).
create function private.job_unit_id(j public.jobs) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(j.unit_resource_id, (select r.unit_resource_id from public.reservations r where r.resource_id = j.reservation_resource_id))
$$;
grant execute on function private.job_unit_id(public.jobs) to authenticated, service_role;

-- Every consent request on the owner's flats, open ones first: the fault, the
-- technician, earlier repairs of the flat in the 60 days before, who stays now
-- (only how many: no names or contacts), the options and the owner's answer.
create function public.owner_requests()
returns table (
  job_id        text,
  case_id       text,
  flat          text,
  title         text,
  details       text,
  technician    text,
  earlier       jsonb,   -- [{ "on": "2026-11-12", "what": "No heating, gas boiler shows F.28" }]
  guests_now    jsonb,   -- { "adults": 2, "children": 1, "infants": 0, "until": "2026-12-01" } or null
  options       jsonb,   -- jobs.decision_options
  decision      text,
  consent       owner_consent,
  asked_at      timestamptz,
  open          boolean, -- waiting for the owner's answer
  choice        text,
  signed_as     text,
  call_asked_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  with mine as (
    select j.*, private.job_unit_id(j) as flat_id
    from public.jobs j
    where j.owner_consent is not null
  )
  select j.id,
         (select min(cj.case_id) from public.case_jobs cj where cj.job_id = j.id),
         u.name, j.title, j.details,
         (select p.name from public.people p where p.id = j.dispatched_to_id),
         (select coalesce(jsonb_agg(jsonb_build_object('on', c.scheduled_date, 'what', c.doc ->> 'name') order by c.scheduled_date), '[]')
            from public.cleaning_and_repairs c
            where c.unit_resource_id = u.resource_id and c.department = 'maintenance' and c.status = 'finished'
              and c.scheduled_date >= (j.created_at at time zone 'Europe/Berlin')::date - 60
              and c.scheduled_date <= (j.created_at at time zone 'Europe/Berlin')::date),
         (select jsonb_build_object(
                   'adults', coalesce((r.doc -> 'guest' -> 'composition' ->> 'adults')::int, 0),
                   'children', coalesce((r.doc -> 'guest' -> 'composition' ->> 'children')::int, 0),
                   'infants', coalesce((r.doc -> 'guest' -> 'composition' ->> 'infants')::int, 0),
                   'until', r.departure_date)
            from public.reservations r
            where r.unit_resource_id = u.resource_id
              and r.lifecycle_state not in ('cancelled', 'expired', 'no_show')
              and r.arrival_date <= (now() at time zone 'Europe/Berlin')::date
              and r.departure_date >= (now() at time zone 'Europe/Berlin')::date
            order by r.arrival_date desc limit 1),
         j.decision_options, j.decision, j.owner_consent, j.owner_consent_at,
         j.waiting_for is not distinct from 'owner_consent', j.owner_choice, j.owner_signed_as, j.owner_call_asked_at
  from mine j
  join public.units u on u.resource_id = j.flat_id
  where j.flat_id in (select private.owner_unit_ids())
  order by (j.waiting_for is not distinct from 'owner_consent') desc, j.owner_consent_at desc
$$;

-- For the owner's information: the jobs of the last 30 days on their flats and
-- on the buildings their flats are in, with the report once there is one.
-- Consent requests are in owner_requests().
create function public.owner_updates()
returns table (
  job_id      text,
  kind        job_kind,
  title       text,
  place       text,      -- the flat, or "Whole building" for a building-wide job
  status      job_status,
  report      text,
  reported_at timestamptz,
  created_at  timestamptz
)
language sql stable security definer set search_path = '' as $$
  with flats as (
    select u.resource_id, u.name, u.parent_pms_id from public.units u
    where u.resource_id in (select private.owner_unit_ids())
  )
  select j.id, j.kind, j.title,
         coalesce((select f.name from flats f where f.resource_id = private.job_unit_id(j)), 'Whole building'),
         j.status, j.report, j.reported_at, j.created_at
  from public.jobs j
  where j.owner_consent is null
    and j.created_at >= now() - interval '30 days'
    and (
      private.job_unit_id(j) in (select f.resource_id from flats f)
      or exists (
        select 1 from public.properties p, flats f
        where p.resource_id = j.property_resource_id
          and (f.parent_pms_id = p.pms_id or f.parent_pms_id like p.pms_id || '.%')
      )
    )
  order by j.created_at desc
$$;

-- The owner's month: how many flats, how full they were (booked nights over
-- the nights of the month), and the repairs (Arbio's maintenance plan and our
-- repair jobs), with how many needed the owner's OK.
create function public.owner_month(day date)
returns table (flats int, occupancy_pct int, repairs int, repairs_needing_ok int)
language sql stable security definer set search_path = '' as $$
  with flats as (select resource_id from public.units where resource_id in (select private.owner_unit_ids())),
  bounds as (
    select date_trunc('month', day)::date as first, (date_trunc('month', day) + interval '1 month')::date as next
  ),
  nights as (
    select coalesce(sum(greatest(0, least(r.departure_date, b.next) - greatest(r.arrival_date, b.first))), 0) as booked
    from public.reservations r, bounds b
    where r.unit_resource_id in (select resource_id from flats)
      and r.lifecycle_state not in ('cancelled', 'expired', 'no_show')
  ),
  ours as (
    select j.* from public.jobs j, bounds b
    where j.kind = 'repair' and private.job_unit_id(j) in (select resource_id from flats)
      and (j.created_at at time zone 'Europe/Berlin')::date >= b.first
      and (j.created_at at time zone 'Europe/Berlin')::date < b.next
  )
  select (select count(*) from flats)::int,
         case when (select count(*) from flats) = 0 then 0
              else round(100.0 * (select booked from nights) / ((select count(*) from flats) * (select next - first from bounds)))::int end,
         ((select count(*) from ours)
           + (select count(*) from public.cleaning_and_repairs c, bounds b
              where c.department = 'maintenance' and c.unit_resource_id in (select resource_id from flats)
                and c.scheduled_date >= b.first and c.scheduled_date < b.next))::int,
         (select count(*) from ours where owner_consent is not null)::int
  where day is not null
$$;

-- Who the owner is (their company, as on their record) and their contact in
-- Property Management: Arbio's property manager named on the property their
-- flats belong to. No row for anyone who is not an owner.
create function public.owner_profile()
returns table (company text, contact_name text, contact_phone text)
language sql stable security definer set search_path = '' as $$
  select o.name, contact.name, contact.phone
  from public.people o
  left join lateral (
    select trim(concat_ws(' ', c ->> 'firstName', c ->> 'lastName')) as name, c ->> 'phone' as phone
    from public.properties p, jsonb_array_elements(coalesce(p.doc -> 'pointOfContacts', '[]')) c
    where c ->> 'type' = 'property_manager_arbio'
      and exists (
        select 1 from public.units u
        where u.resource_id in (select private.owner_unit_ids())
          and (u.parent_pms_id = p.pms_id or u.parent_pms_id like p.pms_id || '.%')
      )
    order by p.pms_id
    limit 1
  ) contact on true
  where o.id = private.owner_person_id() and o.type = 'Owner'
$$;

revoke execute on function public.owner_requests(), public.owner_updates(), public.owner_month(date), public.owner_profile()
  from public, anon;
grant execute on function public.owner_requests(), public.owner_updates(), public.owner_month(date), public.owner_profile()
  to authenticated;
