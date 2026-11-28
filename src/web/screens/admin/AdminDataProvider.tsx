import { useMemo, type ReactNode } from 'react'
import { useServerNow } from '../../api'
import { emptyPlaceBook } from '../../../domain/places'
import { adminDeskOf } from '../../../domain/teams'
import { useLive, useLiveQuery, type Connection } from '../../live'
import { loadPlaces } from '../../places'
import { supabase, useSession } from '../../session'
import { AdminContext, type AdminData, type Person, type Stay } from './data'
import type { Building } from './logic/tracker'
import type { CallRow } from './logic/calls'

async function loadPeople(): Promise<Person[]> {
  const { data, error } = await supabase.from('people').select('id, name, type, parent_id').in('type', ['Team', 'Employee'])
  if (error) throw new Error(error.message)
  return data.map((p) => ({ id: p.id, name: p.name, type: p.type, parentId: p.parent_id }))
}

async function loadStays(ids: string[]): Promise<Stay[]> {
  if (ids.length === 0) return []
  const { data, error } = await supabase
    .from('reservations')
    .select('resource_id, guest_full_name, channel_reservation_id, channel_name, arrival_date, departure_date, unit_resource_id, units(name, parent_pms_id)')
    .in('resource_id', ids)
  if (error) throw new Error(error.message)
  return data.map((r) => ({
    id: r.resource_id,
    guestName: r.guest_full_name,
    bookingCode: r.channel_reservation_id,
    channel: r.channel_name,
    arrival: r.arrival_date,
    departure: r.departure_date,
    unitId: r.unit_resource_id,
    unitName: (r.units as { name: string } | null)?.name ?? r.unit_resource_id,
    buildingPmsId: (r.units as { parent_pms_id: string } | null)?.parent_pms_id ?? null,
  }))
}

/** Buildings and properties, a building named after its property ("Lindenhof"). A handful of rows. */
async function loadBuildings(): Promise<Building[]> {
  const { data, error } = await supabase.from('properties').select('resource_id, layer, pms_id, parent_pms_id, id_reference, doc')
  if (error) throw new Error(error.message)
  const nameOf = (doc: unknown) => (doc as { profile?: { name?: string } } | null)?.profile?.name ?? null
  const byPms = new Map(data.map((p) => [p.pms_id, p]))
  return data
    .filter((p) => p.layer !== 'city')
    .map((p) => ({
      id: p.resource_id,
      pmsId: p.pms_id,
      ref: p.id_reference,
      name: nameOf(p.doc) ?? nameOf(p.parent_pms_id ? byPms.get(p.parent_pms_id)?.doc : null) ?? p.id_reference,
    }))
}

const worst = (connections: Connection[]): Connection =>
  connections.includes('reconnecting') ? 'reconnecting' : connections.includes('connecting') ? 'connecting' : 'live'

/** Loads what every admin screen reads and keeps it live. Renders nothing until an admin is signed in. */
export function AdminDataProvider({ children }: { children: ReactNode }) {
  const { session } = useSession()
  const staff = session?.role === 'admin' ? session : null
  const enabled = staff !== null

  const cases = useLive('cases', { order: { column: 'created_at' }, enabled })
  const jobs = useLive('jobs', { order: { column: 'due_at' }, enabled })
  const caseJobs = useLive('case_jobs', { key: (l) => `${l.case_id}:${l.job_id}`, enabled })
  // Every guest conversation, for the Conversations inbox and its live count.
  const messages = useLive('messages', { order: { column: 'created_at' }, enabled })
  const people = useLiveQuery('people', loadPeople, [], enabled)
  const buildings = useLiveQuery('buildings', loadBuildings, [], enabled)
  const calls = useLive('calls', { order: { column: 'rang_at' }, enabled })

  const stayIds = useMemo(
    () =>
      [
        ...new Set([
          ...cases.rows.map((c) => c.reservation_resource_id),
          ...jobs.rows.map((j) => j.reservation_resource_id),
          ...messages.rows.map((m) => m.reservation_resource_id),
          ...calls.rows.map((c) => c.reservation_resource_id),
        ]),
      ]
        .filter((id): id is string => id !== null)
        .sort(),
    [cases.rows, jobs.rows, messages.rows, calls.rows],
  )
  const stays = useLiveQuery(`stays:${stayIds.join(',')}`, () => loadStays(stayIds), [], enabled)
  const places = useLiveQuery('places', loadPlaces, [], enabled)
  // The server's time: in a demo the world player moves it, and due times follow.
  const now = useServerNow()

  const value = useMemo<AdminData | null>(() => {
    if (!staff) return null
    const byId = new Map((people.value ?? []).map((p) => [p.id, p]))
    const team = byId.get(staff.teamId)
    return {
      me: { personId: staff.personId, teamId: staff.teamId, name: byId.get(staff.personId)?.name ?? staff.email ?? '', desk: adminDeskOf(team?.name) },
      cases: cases.rows,
      jobs: jobs.rows,
      caseJobs: caseJobs.rows,
      messages: messages.rows,
      people: byId,
      teams: (people.value ?? []).filter((p) => p.type === 'Team').sort((a, b) => a.name.localeCompare(b.name)),
      stays: new Map((stays.value ?? []).map((s) => [s.id, s])),
      buildings: buildings.value ?? [],
      places: places.value
        ? { ...places.value, reservationUnits: new Map((stays.value ?? []).map((s) => [s.id, s.unitId])) }
        : emptyPlaceBook,
      calls: calls.rows as CallRow[],
      now,
      connection: worst([cases.connection, jobs.connection, caseJobs.connection, messages.connection]),
      loading: cases.loading || jobs.loading || people.loading,
    }
  }, [staff, cases.rows, jobs.rows, caseJobs.rows, messages.rows, messages.connection, people.value, people.loading, stays.value, buildings.value, places.value, calls.rows, now, cases.connection, jobs.connection, caseJobs.connection, cases.loading, jobs.loading])

  if (!value) return null
  return <AdminContext.Provider value={value}>{children}</AdminContext.Provider>
}

