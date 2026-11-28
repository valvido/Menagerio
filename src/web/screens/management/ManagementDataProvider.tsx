import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLive, useLiveQuery, type Connection } from '../../live'
import { supabase, useSession } from '../../session'
import { ManagementContext, type ManagementData, type Person, type Place } from './data'
import { teamLabel } from './logic/labels'

/** The time, moving on every 30 seconds, so due times and overdue jobs stay right. */
function useNow(everyMs = 30_000) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), everyMs)
    return () => clearInterval(timer)
  }, [everyMs])
  return now
}

async function loadPeople(): Promise<Person[]> {
  const { data, error } = await supabase
    .from('people')
    .select('id, name, type, parent_id')
    .in('type', ['Team', 'Employee', 'Technician', 'Cleaner'])
  if (error) throw new Error(error.message)
  return data.map((p) => ({ id: p.id, name: p.name, type: p.type, parentId: p.parent_id }))
}

type PlaceIds = { reservations: string[]; units: string[]; properties: string[] }

async function loadPlaces(ids: PlaceIds): Promise<[string, Place][]> {
  const out: [string, Place][] = []
  if (ids.reservations.length) {
    const { data, error } = await supabase
      .from('reservations')
      .select('resource_id, guest_full_name, arrival_date, departure_date, units(name)')
      .in('resource_id', ids.reservations)
    if (error) throw new Error(error.message)
    for (const r of data) {
      const unit = (r.units as { name: string } | null)?.name ?? r.resource_id
      out.push([r.resource_id, { label: unit, detail: `${r.guest_full_name} · ${r.arrival_date} to ${r.departure_date}` }])
    }
  }
  if (ids.units.length) {
    const { data, error } = await supabase.from('units').select('resource_id, name').in('resource_id', ids.units)
    if (error) throw new Error(error.message)
    for (const u of data) out.push([u.resource_id, { label: u.name, detail: null }])
  }
  if (ids.properties.length) {
    const { data, error } = await supabase.from('properties').select('resource_id, layer, id_reference').in('resource_id', ids.properties)
    if (error) throw new Error(error.message)
    for (const p of data) out.push([p.resource_id, { label: `${p.layer === 'building' ? 'Building' : 'Property'} ${p.id_reference}`, detail: 'several units' }])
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

  const placeIds = useMemo<PlaceIds>(
    () => ({
      reservations: sortedIds(jobs.rows.map((j) => j.reservation_resource_id)),
      units: sortedIds(jobs.rows.map((j) => j.unit_resource_id)),
      properties: sortedIds(jobs.rows.map((j) => j.property_resource_id)),
    }),
    [jobs.rows],
  )
  const places = useLiveQuery(`places:${JSON.stringify(placeIds)}`, () => loadPlaces(placeIds), [], enabled)
  const now = useNow()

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
      places: new Map(places.value ?? []),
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
