// Which pill a case, job or urgency gets, and its label. Plain data, no React,
// so screens and tests share one mapping (GLOSSARY.md: Case status, Job status, Urgency).
import type { Database } from '../../domain/db.types'

type Enums = Database['public']['Enums']
export type CaseStatus = Enums['case_status']
export type JobStatus = Enums['job_status']
export type JobWaitingFor = Enums['job_waiting_for']
export type Urgency = Enums['urgency']
export type JobScope = Enums['job_scope']

/** The six pill looks from design/arbio.css (`p-needs`, `p-progress`, ...). */
export type PillTone = 'needs' | 'progress' | 'wait' | 'done' | 'urgent' | 'agent'

export interface PillLook {
  tone: PillTone
  label: string
}

const CASE: Record<CaseStatus, PillLook> = {
  needs_you: { tone: 'needs', label: 'Needs you' },
  in_progress: { tone: 'progress', label: 'In progress' },
  waiting_on_guest: { tone: 'wait', label: 'Waiting on guest' },
  resolved: { tone: 'done', label: 'Resolved' },
}

const WAITING_FOR: Record<JobWaitingFor, string> = {
  decision: 'Waiting for decision',
  owner_consent: 'Waiting for owner',
  parts: 'Waiting for parts',
  building_management: 'Waiting for building management',
  guest: 'Waiting for the guest',
}

const JOB: Record<JobStatus, PillLook> = {
  to_do: { tone: 'wait', label: 'To do' },
  in_progress: { tone: 'progress', label: 'In progress' },
  waiting: { tone: 'wait', label: 'Waiting' },
  done: { tone: 'done', label: 'Done' },
  cancelled: { tone: 'done', label: 'Cancelled' },
}

const URGENCY: Record<Urgency, PillLook> = {
  urgent: { tone: 'urgent', label: 'Urgent · at once' },
  high: { tone: 'progress', label: 'High · within 2 h' },
  medium: { tone: 'wait', label: 'Medium · today' },
  low: { tone: 'done', label: 'Low · within 24 h' },
}

const SCOPE: Record<JobScope, string> = {
  reservation: 'Reservation',
  unit: 'Unit',
  multi_unit: 'Multi-unit',
}

export function caseStatusLook(status: CaseStatus): PillLook {
  return CASE[status]
}

/**
 * A job past its due time shows as overdue, unless it is already done or cancelled.
 * A waiting job says what it waits for, when known.
 */
export function jobStatusLook(
  status: JobStatus,
  options: { overdue?: boolean; waitingFor?: JobWaitingFor | null } = {},
): PillLook {
  if (status === 'done' || status === 'cancelled') return JOB[status]
  if (options.overdue) return { tone: 'urgent', label: 'Overdue' }
  if (status === 'waiting' && options.waitingFor) {
    return { tone: 'wait', label: WAITING_FOR[options.waitingFor] }
  }
  return JOB[status]
}

export function urgencyLook(urgency: Urgency): PillLook {
  return URGENCY[urgency]
}

export function scopeLabel(scope: JobScope): string {
  return SCOPE[scope]
}
