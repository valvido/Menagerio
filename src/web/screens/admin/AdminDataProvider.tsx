import { useMemo, type ReactNode } from 'react'
import { useServerNow } from '../../api'
import { emptyPlaceBook } from '../../../domain/places'
import { adminDeskOf } from '../../../domain/teams'
import { berlinDate } from '../../../domain/time'
import { useLive, useLiveQuery, type Connection } from '../../live'
import { loadPlaces } from '../../places'
import { supabase, useSession } from '../../session'
import { AdminContext, type AdminData, type Person, type Stay } from './data'
import type { CallRow } from './logic/calls'
import { upcomingDoubleBookings, type UpcomingReservationRow } from './logic/doubleBookings'

async function loadUpcomingBookings(since: string): Promise<UpcomingReservationRow[]> {
  const { data, error } = await supabase
    .from('reservations')
    .select('resource_id, unit_resource_id, guest_full_name, channel_name, arrival_date, departure_date, lifecycle_state, payment_state, doc')
    .gte('departure_date', since)
  if (error) throw new Error(error.message)
  return data
}

async function loadPeople(): Promise<Person[]> {
  const { data, error } = await supabase.from('people').select('id, name, type, parent_id').in('type', ['Team', 'Employee'])
  if (error) throw new Error(error.message)
  return data.map((p) => ({ id: p.id, name: p.name, type: p.type, parentId: p.parent_id }))
}

async function loadStays(ids: string[]): Promise<Stay[]> {
  if (ids.length === 0) return []
  const { data, error } = await supabase
    .from('reservations')
    .select('resource_id, guest_full_name, channel_reservation_id, channel_name, arrival_date, departure_date, unit_resource_id, units(name)')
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
  const today = berlinDate(now)
  // reservations is not in supabase_realtime; watch events + offers so moves and cancellations reload live.
  const upcoming = useLiveQuery(
    `upcoming-bookings:${today}`,
    () => loadUpcomingBookings(today),
    [{ table: 'events' }, { table: 'offers' }],
    enabled,
  )

  const value = useMemo<AdminData | null>(() => {
    if (!staff) return null
    const byId = new Map((people.value ?? []).map((p) => [p.id, p]))
    const team = byId.get(staff.teamId)
    const unitNames = new Map((places.value?.units ?? []).map((u) => [u.resource_id, u.name]))
    return {
      me: { personId: staff.personId, teamId: staff.teamId, name: byId.get(staff.personId)?.name ?? staff.email ?? '', desk: adminDeskOf(team?.name) },
      cases: cases.rows,
      jobs: jobs.rows,
      caseJobs: caseJobs.rows,
      messages: messages.rows,
      people: byId,
      teams: (people.value ?? []).filter((p) => p.type === 'Team').sort((a, b) => a.name.localeCompare(b.name)),
      stays: new Map((stays.value ?? []).map((s) => [s.id, s])),
      places: places.value
        ? { ...places.value, reservationUnits: new Map((stays.value ?? []).map((s) => [s.id, s.unitId])) }
        : emptyPlaceBook,
      calls: calls.rows as CallRow[],
      doubleBookings: upcomingDoubleBookings(upcoming.value ?? [], unitNames, now),
      now,
      connection: worst([cases.connection, jobs.connection, caseJobs.connection, messages.connection]),
      loading: cases.loading || jobs.loading || people.loading,
    }
  }, [staff, cases.rows, jobs.rows, caseJobs.rows, messages.rows, messages.connection, people.value, people.loading, stays.value, places.value, calls.rows, upcoming.value, now, cases.connection, jobs.connection, caseJobs.connection, cases.loading, jobs.loading])

  if (!value) return null
  return <AdminContext.Provider value={value}>{children}</AdminContext.Provider>
}

