-- Three more roles at sign-in, for the Central Ops calendar, the FinOps desk
-- and the Owner app (plan packages 19, 20, 21):
--   central_ops  Central Ops colleagues (team central_ops): every flat and
--                booking, for the calendar and relocations
--   finops       FinOps colleagues (team finops): flats and bookings, for
--                payments, refunds and deposits
--   owner        a flat's owner (people.type = 'Owner'), found by the email
--                on their record; reads only their own flats
--
-- What each may read, on top of nothing:
--   central_ops  properties, units, reservations, cleaning_and_repairs
--   finops       units, reservations
--   owner        their flats through public.owner_flats(); no table directly.
--                The units row holds door and key box instructions and internal
--                notes, so an owner gets only the columns they need.
-- None of them reads cases, jobs, messages, events, conversations, people,
-- rules, workflows, locks, access codes, knowledge or emails. The packages that
-- build their screens add what they need, the same way.
--
-- Which flats an owner owns: Arbio's properties name the owner among their
-- pointOfContacts (type 'owner', with an email). A unit belongs to the property
-- above it (unit → building → property), so no link table is needed.

-- Who is asking ------------------------------------------------------------------

-- The signed-in owner's person id; null for anyone who is not an owner.
create function private.owner_person_id() returns text
language sql stable set search_path = '' as $$
  select case when private.app_role() = 'owner' then auth.jwt() -> 'app_metadata' ->> 'person_id' end
$$;

-- The units of an owner: every unit below a property (or a building or city)
-- whose pointOfContacts name the owner by one of the emails on their record.
-- Security definer: owners cannot read properties, units or people themselves.
create function private.units_of_owner(owner_id text) returns setof text
language sql stable security definer set search_path = '' as $$
  with recursive emails as (
    select lower(c ->> 'value') as email
    from public.people o, jsonb_array_elements(coalesce(o.doc -> 'contacts', '[]')) c
    where o.id = owner_id and o.type = 'Owner' and o.status = 'active' and c ->> 'type' = 'email'
  ),
  owned as (
    select p.pms_id from public.properties p
    where exists (
      select 1 from jsonb_array_elements(coalesce(p.doc -> 'pointOfContacts', '[]')) c
      where c ->> 'type' = 'owner' and lower(c ->> 'email') in (select email from emails)
    )
    union
    select p.pms_id from public.properties p join owned on p.parent_pms_id = owned.pms_id
  )
  select u.resource_id from public.units u where u.parent_pms_id in (select pms_id from owned)
$$;

-- The signed-in owner's units; empty for anyone else.
create function private.owner_unit_ids() returns setof text
language sql stable security definer set search_path = '' as $$
  select private.units_of_owner(private.owner_person_id()) where private.owner_person_id() is not null
$$;

grant execute on function private.owner_person_id(), private.units_of_owner(text), private.owner_unit_ids()
  to authenticated, service_role;

-- The owner's flats, without the door instructions and internal notes in doc.
create function public.owner_flats()
returns table (
  unit_id    text,
  listing_id text,
  name       text,
  bedrooms   int,
  max_guests int
)
language sql stable security definer set search_path = '' as $$
  select u.resource_id, u.id_reference, u.name,
         (u.doc ->> 'bedrooms')::int, (u.doc ->> 'maxOccupancy')::int
  from public.units u
  where u.resource_id in (select private.owner_unit_ids())
  order by u.name
$$;
revoke execute on function public.owner_flats() from public, anon;
grant execute on function public.owner_flats() to authenticated;

-- Access token hook ---------------------------------------------------------------
--
-- As before, plus:
--   Central Ops  → central_ops, with person_id and team_id
--   FinOps       → finops, with person_id and team_id
--   an active Owner in people with that confirmed email → owner, with person_id
--                  (an owner has no team)
-- A colleague's email wins over an owner record with the same email.

create or replace function private.custom_access_token_hook(event jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  meta      jsonb := coalesce(event -> 'claims' -> 'app_metadata', '{}')
                       - 'role' - 'person_id' - 'team_id' - 'reservation_id';
  old_meta  jsonb := coalesce(event -> 'claims' -> 'app_metadata', '{}');
  anonymous boolean := coalesce((event -> 'claims' ->> 'is_anonymous')::boolean, false);
  email     text;
  staff     record;
  owner_id  text;
begin
  if anonymous then
    if old_meta ->> 'role' = 'guest' and old_meta ? 'reservation_id' then
      meta := meta || jsonb_build_object('role', 'guest', 'reservation_id', old_meta ->> 'reservation_id');
    end if;
  else
    select lower(u.email) into email
    from auth.users u
    where u.id = (event ->> 'user_id')::uuid and u.email_confirmed_at is not null;

    select e.id as person_id, t.id as team_id, t.name as team_name into staff
    from public.people e
    join public.people t on t.id = e.parent_id and t.type = 'Team'
    where email is not null
      and e.type = 'Employee' and e.status = 'active'
      and exists (
        select 1 from jsonb_array_elements(coalesce(e.doc -> 'contacts', '[]')) c
        where c ->> 'type' = 'email' and lower(c ->> 'value') = email
      )
    limit 1;

    if staff.team_name in ('guest_comm_de_at', 'guest_experience') then
      meta := meta || jsonb_build_object('role', 'admin', 'person_id', staff.person_id, 'team_id', staff.team_id);
    elsif staff.team_name in ('property_management_de', 'property_management_at') then
      meta := meta || jsonb_build_object('role', 'management', 'person_id', staff.person_id, 'team_id', staff.team_id);
    elsif staff.team_name = 'central_ops' then
      meta := meta || jsonb_build_object('role', 'central_ops', 'person_id', staff.person_id, 'team_id', staff.team_id);
    elsif staff.team_name = 'finops' then
      meta := meta || jsonb_build_object('role', 'finops', 'person_id', staff.person_id, 'team_id', staff.team_id);
    elsif staff.person_id is null and email is not null then
      select o.id into owner_id
      from public.people o
      where o.type = 'Owner' and o.status = 'active'
        and exists (
          select 1 from jsonb_array_elements(coalesce(o.doc -> 'contacts', '[]')) c
          where c ->> 'type' = 'email' and lower(c ->> 'value') = email
        )
      order by o.id
      limit 1;
      if owner_id is not null then
        meta := meta || jsonb_build_object('role', 'owner', 'person_id', owner_id);
      end if;
    end if;
  end if;

  return jsonb_set(event, '{claims,app_metadata}', meta);
end
$$;

-- Row-level security ----------------------------------------------------------
-- Beside the staff policies; a row is readable when any policy lets it through.

create policy "central ops reads" on properties for select to authenticated
  using ((select private.app_role()) = 'central_ops');
create policy "central ops and finops read" on units for select to authenticated
  using ((select private.app_role()) in ('central_ops', 'finops'));
create policy "central ops and finops read" on reservations for select to authenticated
  using ((select private.app_role()) in ('central_ops', 'finops'));
create policy "central ops reads" on cleaning_and_repairs for select to authenticated
  using ((select private.app_role()) = 'central_ops');
