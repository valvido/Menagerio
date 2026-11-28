// What every management screen reads, loaded once for the whole app and kept
// live: the jobs Property Management sees (row-level security picks them),
// who helps on them, the cases they serve, and who is who.
// ManagementDataProvider.tsx loads it; screens read it with useManagement().
import { createContext, useContext } from 'react'
import type { Tables } from '../../../domain/db.types'
import type { Connection } from '../../live'
import type { JobMemberRow, JobRow, Me } from './logic/jobs'

export type Person = { id: string; name: string; type: string; parentId: string | null }
/** Where a job is, in words: "Lindenhof Studio 11", or the guest and the unit for a reservation. */
export type Place = { label: string; detail: string | null }
export type CaseRow = Tables<'cases'>

export type ManagementData = {
  me: Me & { name: string; teamName: string }
  jobs: JobRow[]
  members: JobMemberRow[]
  /** Case ids each job serves. */
  casesOfJob: Map<string, string[]>
  cases: Map<string, CaseRow>
  people: Map<string, Person>
  /** My team's colleagues, me included. */
  colleagues: Person[]
  places: Map<string, Place>
  now: Date
  connection: Connection
  loading: boolean
  /** The last load of something the screens show failed; what is shown is from before, or nothing. */
  error: string | null
  /** Loads everything again now. */
  reload: () => void
}

export const ManagementContext = createContext<ManagementData | null>(null)

export function useManagement(): ManagementData {
  const data = useContext(ManagementContext)
  if (!data) throw new Error('useManagement needs a <ManagementDataProvider> above it')
  return data
}

/** Where a job is: its reservation's unit, its unit, or its building. */
export function placeOf(job: JobRow, places: Map<string, Place>): Place {
  const id = job.reservation_resource_id ?? job.unit_resource_id ?? job.property_resource_id ?? ''
  return places.get(id) ?? { label: id, detail: null }
}

export const nameOf = (people: Map<string, Person>, id: string | null) => (id ? (people.get(id)?.name ?? id) : null)
