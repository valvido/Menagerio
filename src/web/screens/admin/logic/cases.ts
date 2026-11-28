// Which cases an admin sees, in which order, and how many. Pure, no React.
// Words follow GLOSSARY.md: Needs you, Urgency, Case status.
import type { Tables } from '../../../../domain/db.types'
import type { AdminDesk } from '../../../../domain/teams'
import { berlinTimeOnDay, HOUR } from './time'

export type CaseRow = Tables<'cases'>
export type JobRow = Tables<'jobs'>
export type CaseJobRow = Tables<'case_jobs'>
export type Urgency = CaseRow['urgency']

const URGENCY_RANK: Record<Urgency, number> = { urgent: 0, high: 1, medium: 2, low: 3 }

/** Guest Communication's working day ends at 23:00, when the night phone takes over. */
const END_OF_WORKING_DAY = 23

/**
 * When a case is due, from its urgency (GLOSSARY "Urgency"): urgent at once,
 * high within 2 hours, medium the same working day (by 23:00 Berlin, or the
 * next day's 23:00 when it came in later), low within 24 hours.
 */
export function caseDueAt(c: Pick<CaseRow, 'urgency' | 'created_at'>): Date {
  const created = new Date(c.created_at)
  switch (c.urgency) {
    case 'urgent':
      return created
    case 'high':
      return new Date(created.getTime() + 2 * HOUR)
    case 'low':
      return new Date(created.getTime() + 24 * HOUR)
    case 'medium': {
      const today = berlinTimeOnDay(created, END_OF_WORKING_DAY)
      return today > created ? today : berlinTimeOnDay(new Date(created.getTime() + 24 * HOUR), END_OF_WORKING_DAY)
    }
  }
}

const byUrgencyThenDue = (a: CaseRow, b: CaseRow) =>
  URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency] ||
  caseDueAt(a).getTime() - caseDueAt(b).getTime() ||
  a.created_at.localeCompare(b.created_at) ||
  a.id.localeCompare(b.id)

/** The Needs you queue: cases the agent handed to a person, most urgent first, then the earliest due. */
export function needsYouQueue(cases: readonly CaseRow[]): CaseRow[] {
  return cases.filter((c) => c.status === 'needs_you').sort(byUrgencyThenDue)
}

/** Cases being worked on (by the agent or a colleague) or waiting on the guest, most urgent first. */
export function casesInProgress(cases: readonly CaseRow[]): CaseRow[] {
  return cases.filter((c) => c.status === 'in_progress' || c.status === 'waiting_on_guest').sort(byUrgencyThenDue)
}

/**
 * The cases a desk works on. Guest Communication holds every case. Guest
 * Experience sees the cases handed to it: those with a job handed to its team.
 */
export function casesForDesk(
  desk: AdminDesk | null,
  teamId: string,
  data: { cases: readonly CaseRow[]; jobs: readonly JobRow[]; caseJobs: readonly CaseJobRow[] },
): CaseRow[] {
  if (desk === 'guest_communication') return [...data.cases]
  const teamJobs = new Set(data.jobs.filter((j) => j.handed_to_id === teamId).map((j) => j.id))
  const teamCases = new Set(data.caseJobs.filter((l) => teamJobs.has(l.job_id)).map((l) => l.case_id))
  return data.cases.filter((c) => teamCases.has(c.id))
}

export type OverviewCounts = {
  needsYou: number
  open: number
  /** Open cases a colleague took over from the agent. */
  withColleague: number
  /** Open cases taken over by the signed-in colleague. */
  mine: number
  overdue: number
}

/** The numbers at the top of the Overview and in the sidebar, counted from the live rows. */
export function overviewCounts(cases: readonly CaseRow[], me: string, now: Date): OverviewCounts {
  const open = cases.filter((c) => c.status !== 'resolved')
  return {
    needsYou: open.filter((c) => c.status === 'needs_you').length,
    open: open.length,
    withColleague: open.filter((c) => c.taken_over_by_id !== null).length,
    mine: open.filter((c) => c.taken_over_by_id === me).length,
    overdue: open.filter((c) => caseDueAt(c) < now && c.status === 'needs_you').length,
  }
}

/** Overdue first: the longest past due, then the longest waiting, then by id. */
const byLongestWaiting = (a: CaseRow, b: CaseRow) =>
  caseDueAt(a).getTime() - caseDueAt(b).getTime() || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)

const isUrgentNow = (c: CaseRow, now: Date) => c.status === 'needs_you' && (c.urgency === 'urgent' || caseDueAt(c) < now)

/**
 * Overview "Urgent now": Needs you cases that are urgent (a guest is blocked,
 * e.g. can't get in) or already past due, the longest waiting or most overdue first.
 */
export function urgentNow(cases: readonly CaseRow[], now: Date): CaseRow[] {
  return cases.filter((c) => isUrgentNow(c, now)).sort(byLongestWaiting)
}

/** Overview "Needs you today": the rest of the Needs you queue, in queue order. */
export function needsYouToday(cases: readonly CaseRow[], now: Date): CaseRow[] {
  return needsYouQueue(cases).filter((c) => !isUrgentNow(c, now))
}

/** Open cases the agent holds on its own: not resolved, not handed to a person, taken over by nobody. */
export function agentOnlyCount(cases: readonly CaseRow[]): number {
  return cases.filter((c) => c.status !== 'resolved' && c.status !== 'needs_you' && c.taken_over_by_id === null).length
}

/** Overview search: every word must appear in the case id, title, guest or unit. An empty search keeps everything. */
export function matchesSearch(c: Pick<CaseRow, 'id' | 'title'>, stay: { guestName: string; unitName: string } | undefined, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const text = [c.id, c.title, stay?.guestName ?? '', stay?.unitName ?? ''].join(' ').toLowerCase()
  return words.every((w) => text.includes(w))
}
