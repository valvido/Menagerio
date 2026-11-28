import { useMemo, type ReactNode } from 'react'
import { useServerNow } from '../../api'
import { useLive, useLiveQuery, type Connection } from '../../live'
import { supabase, useSession } from '../../session'
import { whereIsJob, type PlaceBook } from '../../../domain/places'
import { loadPlaces, type Places } from '../../places'
import { ManagementContext, type ManagementData, type Person, type Place } from './data'
import type { JobRow } from './logic/jobs'
import { teamLabel } from './logic/labels'

async function loadPeople(): Promise<Person[]> {
  const { data, error } = await supabase
    .from('people')
    .select('id, name, type, parent_id')
    .in('type', ['Team', 'Employee', 'Technician', 'Cleaner'])
  if (error) throw new Error(error.message)
  return data.map((p) => ({ id: p.id, name: p.name, type: p.type, parentId: p.parent_id }))
}

/** The reservations jobs cover: their unit, and the guest and dates as the detail. */
async function loadReservations(ids: string[]): Promise<{ id: string; unitId: string; detail: string }[]> {
  if (ids.length === 0) return []
  const { data, error } = await supabase
    .from('reservations')
    .select('resource_id, unit_resource_id, guest_full_name, arrival_date, departure_date')
    .in('resource_id', ids)
  if (error) throw new Error(error.message)
  return data.map((r) => ({ id: r.resource_id, unitId: r.unit_resource_id, detail: `${r.guest_full_name} · ${r.arrival_date} to ${r.departure_date}` }))
}

/** Where each job is, by the id of what it covers (src/domain/places). */
function placesOf(jobs: readonly JobRow[], places: Places, stays: { id: string; unitId: string; detail: string }[]): Map<string, Place> {
  const book: PlaceBook = { ...places, reservationUnits: new Map(stays.map((s) => [s.id, s.unitId])) }
  const detail = new Map(stays.map((s) => [s.id, s.detail]))
  const out = new Map<string, Place>()
  for (const job of jobs) {
    const id = job.reservation_resource_id ?? job.unit_resource_id ?? job.property_resource_id
    if (id && !out.has(id)) out.set(id, { label: whereIsJob(job, book), detail: detail.get(id) ?? null })
  }
  return out
}

async function loadCaseJobs(): Promise<{ case_id: string; job_id: string }[]> {
  const { data, error } = await supabase.from('case_jobs').select('case_id, job_id')
  if (error) throw new Error(error.message)
  return data
}

const worst = (connections: Connection[]): Connection =>
  connections.includes('reconnecting') ? 'reconnecting' : connections.includes('connecting') ? 'connecting' : 'live'

const sortedIds = (ids: (string | null)[]) => [...new Set(ids.filter((id): id is string => id !== null))].sort()

/** Loads what every management screen reads and keeps it live. Renders nothing until a management colleague is signed in. */
export function ManagementDataProvider({ children }: { children: ReactNode }) {
  const { session } = useSession()
  const staff = session?.role === 'management' ? session : null
  const enabled = staff !== null

  const jobs = useLive('jobs', { order: { column: 'due_at' }, enabled })
  const members = useLive('job_members', { key: (m) => `${m.job_id}:${m.person_id}`, enabled })
  // Load the links again whenever a job or a case changes (also correct now that case_jobs is published)
  // (opening a job for a case writes both), so a job's cases appear while the app is open.
  const caseJobs = useLiveQuery('case-jobs', loadCaseJobs, [{ table: 'jobs' }, { table: 'cases' }], enabled)
  const cases = useLive('cases', { enabled })
  const people = useLiveQuery('people', loadPeople, [], enabled)

  const reservationIds = useMemo(() => sortedIds(jobs.rows.map((j) => j.reservation_resource_id)), [jobs.rows])
  const reservations = useLiveQuery(`reservations:${reservationIds.join(',')}`, () => loadReservations(reservationIds), [], enabled)
  const placeBook = useLiveQuery('places', loadPlaces, [], enabled)
  const places = {
    value: useMemo(
      () => (placeBook.value && reservations.value ? placesOf(jobs.rows, placeBook.value, reservations.value) : null),
      [jobs.rows, placeBook.value, reservations.value],
    ),
    error: placeBook.error ?? reservations.error,
    reload: () => [placeBook, reservations].forEach((source) => source.reload()),
  }
  // The server's time: in a demo the world player moves it, and due times follow.
  const now = useServerNow()

  const value = useMemo<ManagementData | null>(() => {
    if (!staff) return null
    const byId = new Map((people.value ?? []).map((p) => [p.id, p]))
    const casesOfJob = new Map<string, string[]>()
    for (const link of caseJobs.value ?? []) casesOfJob.set(link.job_id, [...(casesOfJob.get(link.job_id) ?? []), link.case_id].sort())
    return {
      me: {
        personId: staff.personId,
        teamId: staff.teamId,
        name: byId.get(staff.personId)?.name ?? staff.email ?? '',
        teamName: teamLabel(byId.get(staff.teamId)?.name ?? ''),
      },
      jobs: jobs.rows,
      members: members.rows,
      casesOfJob,
      cases: new Map(cases.rows.map((c) => [c.id, c])),
      people: byId,
      colleagues: (people.value ?? []).filter((p) => p.type === 'Employee' && p.parentId === staff.teamId),
      places: places.value ?? new Map(),
      now,
      connection: worst([jobs.connection, members.connection, caseJobs.connection, cases.connection]),
      loading: jobs.loading || people.loading,
      error: jobs.error ?? people.error ?? places.error ?? caseJobs.error ?? cases.error ?? members.error,
      reload: () => [jobs, members, caseJobs, cases, people, places].forEach((source) => source.reload()),
    }
    // The reload functions are new on every render; the rows and errors they reload are listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [staff, people.value, people.loading, people.error, caseJobs.value, caseJobs.error, jobs.rows, jobs.loading, jobs.error, members.rows, members.error, cases.rows, cases.error, places.value, places.error, now, jobs.connection, members.connection, caseJobs.connection, cases.connection])

  if (!value) return null
  return <ManagementContext.Provider value={value}>{children}</ManagementContext.Provider>
}
