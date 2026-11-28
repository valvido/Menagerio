// The stay behind a case: guest, unit, building and city, and the teams that serve that city.
import type { Tx } from '../../postgres/index.ts'

export type Stay = {
  reservationId: string
  guestName: string
  unitId: string
  unitName: string
  buildingId: string | null
  city: 'Berlin' | 'Vienna'
  arrivalDate: string
  departureDate: string
  lifecycleState: string
}

export async function loadStay(tx: Tx, reservationId: string): Promise<Stay | null> {
  const [row] = await tx<(Omit<Stay, 'city'> & { cityCode: string | null })[]>`
    select r.resource_id as "reservationId", r.guest_full_name as "guestName", r.unit_resource_id as "unitId",
           u.name as "unitName", r.arrival_date::text as "arrivalDate", r.departure_date::text as "departureDate",
           r.lifecycle_state as "lifecycleState",
           (select b.resource_id from properties b where b.pms_id = u.parent_pms_id) as "buildingId",
           (select c.id_reference from properties c where c.pms_id = split_part(u.parent_pms_id, '.', 1)) as "cityCode"
    from reservations r join units u on u.resource_id = r.unit_resource_id
    where r.resource_id = ${reservationId}`
  if (!row) return null
  const { cityCode, ...stay } = row
  return { ...stay, city: cityCode === 'VIE' ? 'Vienna' : 'Berlin' }
}

const TEAM_NAMES = {
  Berlin: { property_management: 'property_management_de', cleaning_partner: 'CleanCrew Berlin' },
  Vienna: { property_management: 'property_management_at', cleaning_partner: 'Sauber & Co Wien' },
} as const

export type TeamRole = 'property_management' | 'cleaning_partner' | 'guest_experience' | 'central_ops'

/** The team in people that does this kind of work in the city. */
export async function teamFor(tx: Tx, city: Stay['city'], role: TeamRole): Promise<string> {
  const name = role === 'guest_experience' || role === 'central_ops' ? role : TEAM_NAMES[city][role]
  const [row] = await tx<{ id: string }[]>`select id from people where type = 'Team' and name = ${name}`
  if (!row) throw new Error(`no team ${name} in people`)
  return row.id
}

/** Outside companies in the city: technicians the agent may dispatch a job to. */
export async function partnersIn(tx: Tx, city: Stay['city']) {
  return tx<{ id: string; name: string; description: string }[]>`
    select id, name, coalesce(doc ->> 'description', '') as description from people
    where type = 'Technician' and status = 'active' and doc -> 'attributes' ->> 'city' = ${city === 'Vienna' ? 'Wien' : 'Berlin'}
    order by name`
}
