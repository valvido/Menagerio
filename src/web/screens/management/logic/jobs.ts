// What the management app decides about jobs. Pure, no React, no I/O.
// Words follow GLOSSARY.md: Job, Held by, Field route, Decision, Checked.
import type { Tables } from '../../../../domain/db.types'
import { decisionOptionsSchema, type Actor, type DecisionOption, type JobChange } from '../../../../domain/events'
import { allowedChanges, isClosed, isOverdue, type JobStage, type JobState } from '../../../../domain/jobs'

export type JobRow = Tables<'jobs'>
export type JobMemberRow = Tables<'job_members'>
export type ChangeKind = JobChange['kind']

/** The signed-in Property Management colleague, as the job rules see them. */
export type Me = { personId: string; teamId: string }

export const actorOf = (me: Me): Actor => ({ kind: 'colleague', personId: me.personId, teamId: me.teamId, role: 'management' })

/** The options the agent prepared on a decision job, or null when there are none or they do not parse. */
export function decisionOptionsOf(job: Pick<JobRow, 'decision_options'>): DecisionOption[] | null {
  if (job.decision_options === null) return null
  const parsed = decisionOptionsSchema.safeParse(job.decision_options)
  return parsed.success ? parsed.data : null
}

/** A jobs row as the job rules in src/domain/jobs see it. */
export function jobState(row: JobRow): JobState {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    waitingFor: row.waiting_for,
    stage: row.stage,
    handedToId: row.handed_to_id,
    heldById: row.held_by_id,
    dispatchedToId: row.dispatched_to_id,
    bookedFor: row.booked_for,
    decisionOptions: decisionOptionsOf(row),
    decision: row.decision,
    ownerConsent: row.owner_consent,
    ownerChoice: row.owner_choice,
    reportedAt: row.reported_at,
    checkedAt: row.checked_at,
  }
}

/** The changes `me` may make to the job now: which buttons to show. */
export const allowedFor = (row: JobRow, me: Me): Set<ChangeKind> => new Set(allowedChanges(jobState(row), actorOf(me)))

/** Earliest due first, which puts overdue jobs first; then by id so the order is stable. */
export const byDue = (a: JobRow, b: JobRow) => Date.parse(a.due_at) - Date.parse(b.due_at) || a.id.localeCompare(b.id)

export const overdue = (job: JobRow, now: Date) => isOverdue({ status: job.status, dueAt: job.due_at }, now)

/**
 * The field route of whoever is signed in: the open jobs they hold, earliest
 * due first (so overdue first). `done` are the ones they finished, latest first.
 */
export function fieldRoute(jobs: readonly JobRow[], personId: string): { open: JobRow[]; done: JobRow[] } {
  const mine = jobs.filter((j) => j.held_by_id === personId)
  return {
    open: mine.filter((j) => !isClosed(j.status)).sort(byDue),
    done: mine.filter((j) => j.status === 'done').sort((a, b) => b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id)),
  }
}

export type Holder = { personId: string; jobs: JobRow[] }
export type Partner = { partnerId: string; jobs: JobRow[] }

export type TeamBoard = {
  /** Open jobs handed to the team that nobody holds yet: anyone in the team can take them. */
  notTaken: JobRow[]
  /** Every colleague in the team, me first, then by name; each with the open jobs they hold. */
  holders: Holder[]
  /** Outside companies the team's open jobs are dispatched to; the team follows up. */
  partners: Partner[]
}

/**
 * The team board: what nobody has taken yet, who has what, and what is with
 * partners. Only open jobs handed to the team; each list overdue first.
 */
export function teamBoard(
  jobs: readonly JobRow[],
  input: { teamId: string; me: string; colleagues: readonly { id: string; name: string }[] },
): TeamBoard {
  const open = jobs.filter((j) => j.handed_to_id === input.teamId && !isClosed(j.status)).sort(byDue)
  const colleagues = [...input.colleagues].sort((a, b) => Number(b.id === input.me) - Number(a.id === input.me) || a.name.localeCompare(b.name))
  const partnerIds = [...new Set(open.map((j) => j.dispatched_to_id).filter((id): id is string => id !== null))].sort()
  return {
    notTaken: open.filter((j) => j.held_by_id === null),
    holders: colleagues.map((c) => ({ personId: c.id, jobs: open.filter((j) => j.held_by_id === c.id) })),
    partners: partnerIds.map((partnerId) => ({ partnerId, jobs: open.filter((j) => j.dispatched_to_id === partnerId) })),
  }
}

const URGENCY_RANK: Record<JobRow['urgency'], number> = { urgent: 0, high: 1, medium: 2, low: 3 }

/**
 * The decisions waiting for the team: jobs handed to it that wait for a
 * choice between the agent's options, or for the owner's consent. Most
 * urgent first, then the earliest due.
 */
export function decisionsFor(jobs: readonly JobRow[], teamId: string): JobRow[] {
  return jobs
    .filter((j) => j.handed_to_id === teamId && (j.waiting_for === 'decision' || j.waiting_for === 'owner_consent'))
    .sort((a, b) => URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency] || byDue(a, b))
}

/** The visit's steps, in order, as the job tracker shows them. */
export const STAGES: readonly JobStage[] = ['accepted', 'en_route', 'on_site', 'in_progress', 'done']

export const STAGE_LABEL: Record<JobStage, string> = {
  accepted: 'Job accepted',
  en_route: 'On the way',
  on_site: 'Arrived',
  in_progress: 'Working on it',
  done: 'Job done',
}

const STAGE_ACTION: Record<JobStage, string> = {
  accepted: 'Accept job',
  en_route: 'I’m on the way',
  on_site: 'I’m here',
  in_progress: 'Start work',
  done: 'Mark job done',
}

/**
 * The one tap that moves the holder's visit on, or null when there is none:
 * the job is done or waiting, the next step is not allowed, or a dispatched
 * job would be marked done (it is done once Property Management checked it).
 */
export function nextStage(row: JobRow, allowed: ReadonlySet<ChangeKind>): { stage: JobStage; action: string } | null {
  if (!allowed.has('stage') || isClosed(row.status)) return null
  const at = row.stage === null ? -1 : STAGES.indexOf(row.stage)
  const stage = STAGES[at + 1]
  if (!stage) return null
  if (stage === 'done' && row.dispatched_to_id !== null) return null
  return { stage, action: STAGE_ACTION[stage] }
}

/** What to do next on a job of the field route, in a few words. */
export function nextLabel(row: JobRow, allowed: ReadonlySet<ChangeKind>): string {
  if (row.status === 'done') return 'Done'
  if (row.status === 'cancelled') return 'Cancelled'
  if (row.waiting_for === 'decision') return 'Waiting for a decision'
  if (row.waiting_for === 'owner_consent') return 'Waiting for the owner’s consent'
  if (row.waiting_for) return `Waiting for ${row.waiting_for.replace('_', ' ')}`
  if (row.dispatched_to_id && allowed.has('check')) return row.reported_at ? 'Check the work' : 'With the partner'
  return nextStage(row, allowed)?.action ?? 'Write the report'
}

type EventLike = Pick<Tables<'events'>, 'kind' | 'occurred_at' | 'visibility' | 'data'>

/**
 * When each step of the current holder's visit happened, from the job's
 * timeline: taking a job accepts it, each stage tap records its stage, a
 * report that closes the job and a check record done. A hand-off (to a
 * colleague or another team) starts over. The latest time wins when a step
 * happened twice.
 */
export function stageTimes(events: readonly EventLike[]): Partial<Record<JobStage, string>> {
  let times: Partial<Record<JobStage, string>> = {}
  const sorted = [...events].filter((e) => e.visibility === 'internal').sort((a, b) => a.occurred_at.localeCompare(b.occurred_at))
  for (const e of sorted) {
    const change = (e.data as { change?: { kind?: string; stage?: JobStage; outcome?: string } } | null)?.change
    if (!change) continue
    // A hand-off starts the visit over for whoever holds the job next.
    if (change.kind === 'handOver' || change.kind === 'handTo') times = {}
    else if (change.kind === 'take') times = { accepted: e.occurred_at }
    else if (change.kind === 'stage' && change.stage) times[change.stage] = e.occurred_at
    else if (change.kind === 'check' || (change.kind === 'report' && e.kind === 'job_done')) times.done = e.occurred_at
  }
  return times
}

export type Outcome = NonNullable<JobRow['outcome']>

export const OUTCOMES: readonly { value: Outcome; label: string }[] = [
  { value: 'fixed_on_site', label: 'Fixed on site' },
  { value: 'needs_technician', label: 'Needs technician' },
  { value: 'needs_owner_ok', label: 'Needs owner OK' },
  { value: 'needs_move', label: 'Needs a move' },
]

/** What a report with this outcome does to the job, as the job rules decide it. */
export type ReportEffect = 'closes' | 'waits_for_owner' | 'stays_open'

export function reportEffect(outcome: Outcome, job: Pick<JobRow, 'dispatched_to_id'>): ReportEffect {
  if (outcome === 'fixed_on_site' && job.dispatched_to_id === null) return 'closes'
  if (outcome === 'needs_owner_ok') return 'waits_for_owner'
  return 'stays_open'
}

/**
 * Where a job's row stands, as far as a change can move it: its last update
 * and who was asked to join (asking to join changes only job_members). A
 * change that went through is not seen until this moves on.
 */
export function rowVersion(job: Pick<JobRow, 'id' | 'updated_at'> | undefined, members: readonly Pick<JobMemberRow, 'job_id'>[]): string | undefined {
  if (!job) return undefined
  return `${job.updated_at}|${members.filter((m) => m.job_id === job.id).length}`
}

/** A change casework made, sent while the job's row stood at `version`. */
export type SentChange = { jobId: string; version: string | undefined }

/**
 * Whether the screen still waits for a change it sent to show up: the job's
 * live row has not moved on since. Until then, another tap would send a
 * second event for what is already done.
 */
export const stillWaiting = (sent: SentChange | null, currentVersion: (jobId: string) => string | undefined): boolean =>
  sent !== null && sent.version !== undefined && currentVersion(sent.jobId) === sent.version
