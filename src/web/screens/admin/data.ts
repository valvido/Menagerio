// What every admin screen reads, loaded once for the whole dashboard and kept
// live: cases, jobs and their links, plus who is who. Screens read it with
// useAdmin(); the case screen adds its own conversation (useCaseThread).
// AdminDataProvider.tsx loads it.
import { createContext, useContext } from 'react'
import type { PlaceBook } from '../../../domain/places'
import type { AdminDesk } from '../../../domain/teams'
import { useLive, type Connection } from '../../live'
import type { CallRow } from './logic/calls'
import type { CaseJobRow, CaseRow, JobRow } from './logic/cases'
import type { Building } from './logic/tracker'
import type { EventRow, MessageRow } from './logic/timeline'

export type Person = { id: string; name: string; type: string; parentId: string | null }
export type Stay = {
  id: string
  guestName: string
  bookingCode: string
  channel: string
  arrival: string
  departure: string
  unitId: string
  unitName: string
  /** The unit's building, by pms id (units.parent_pms_id). */
  buildingPmsId: string | null
}

export type AdminData = {
  me: { personId: string; teamId: string; name: string; desk: AdminDesk | null }
  cases: CaseRow[]
  jobs: JobRow[]
  caseJobs: CaseJobRow[]
  /** Every message of every guest conversation, oldest first. */
  messages: MessageRow[]
  people: Map<string, Person>
  /** The teams a job can be handed to, by name. */
  teams: Person[]
  stays: Map<string, Stay>
  /** Every building, named after its property (Lindenhof), for the Cases tracker. */
  buildings: Building[]
  /** Every property, building and unit, and the unit of each stay: to say where a job is. */
  places: PlaceBook
  /** Calls not over yet, and the ones that ended (Live assist). */
  calls: CallRow[]
  now: Date
  connection: Connection
  loading: boolean
}

export const AdminContext = createContext<AdminData | null>(null)

export function useAdmin(): AdminData {
  const data = useContext(AdminContext)
  if (!data) throw new Error('useAdmin needs an <AdminDataProvider> above it')
  return data
}

/** One case's conversation: the guest's thread (all of the reservation's messages) and the case's events, live. */
export function useCaseThread(c: CaseRow | undefined) {
  const messages = useLive('messages', {
    filter: { reservation_resource_id: c?.reservation_resource_id ?? '' },
    order: { column: 'created_at' },
    enabled: Boolean(c?.reservation_resource_id),
  })
  const events = useLive('events', { filter: { case_id: c?.id ?? '' }, order: { column: 'occurred_at' }, enabled: Boolean(c) })
  return {
    messages: messages.rows as MessageRow[],
    events: events.rows as EventRow[],
    loading: messages.loading || events.loading,
  }
}
