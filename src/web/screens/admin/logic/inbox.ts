// The Inbox's Urgent tab, without React: what needs a person now, as the
// Overview shows it. One list for both, so the Overview's cards, the Urgent
// tab and the sidebar's Inbox count always agree.
import { mayTalkToGuests, type AdminDesk } from '../../../../domain/teams'
import { urgentNow, type CaseJobRow, type CaseRow, type JobRow } from './cases'
import type { DoubleBookingAlert } from './doubleBookings'
import { isOverdue } from './jobs'

export type UrgentItem =
  | { kind: 'case'; key: string; case: CaseRow }
  /** A ticket past its due time; `caseId` is the first case it serves, when any. */
  | { kind: 'job'; key: string; job: JobRow; caseId: string | null }
  | { kind: 'double'; key: string; alert: DoubleBookingAlert }

/**
 * Tickets past their due time that this desk follows: every team's for Guest
 * Communication (it keeps guests informed), its own team's otherwise. The
 * longest overdue first.
 */
export function lateJobsFor(jobs: readonly JobRow[], desk: AdminDesk | null, teamId: string, now: Date): JobRow[] {
  return jobs.filter((j) => isOverdue(j, now) && (mayTalkToGuests(desk) || j.handed_to_id === teamId)).sort((a, b) => a.due_at.localeCompare(b.due_at))
}

/**
 * The Urgent tab: guests blocked or past due (Urgent now) first, then double
 * bookings (a guest arrives to a flat someone else booked), then overdue tickets.
 * `cases` are the desk's cases.
 */
export function urgentItems(input: {
  cases: readonly CaseRow[]
  jobs: readonly JobRow[]
  caseJobs: readonly CaseJobRow[]
  doubleBookings: readonly DoubleBookingAlert[]
  desk: AdminDesk | null
  teamId: string
  now: Date
}): UrgentItem[] {
  const caseOf = new Map<string, string>()
  for (const link of input.caseJobs) if (!caseOf.has(link.job_id)) caseOf.set(link.job_id, link.case_id)
  return [
    ...urgentNow(input.cases, input.now).map((c): UrgentItem => ({ kind: 'case', key: `case:${c.id}`, case: c })),
    ...input.doubleBookings.map((a): UrgentItem => ({ kind: 'double', key: `double:${a.id}`, alert: a })),
    ...lateJobsFor(input.jobs, input.desk, input.teamId, input.now).map((j): UrgentItem => ({ kind: 'job', key: `job:${j.id}`, job: j, caseId: caseOf.get(j.id) ?? null })),
  ]
}

/**
 * The sidebar's Inbox count: every case waiting for a person, plus the tickets
 * and double bookings in Urgent (urgent cases already wait for a person). The
 * same number as the cards on the Overview.
 */
export function inboxCount(needsYou: number, urgent: readonly UrgentItem[]): number {
  return needsYou + urgent.filter((i) => i.kind !== 'case').length
}
