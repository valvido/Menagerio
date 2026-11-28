// The Cases tracker: every case with its stage on the board, its jobs as
// chips, the progress the guest sees, the filters, and which cases go together
// because they share a job in one building. Pure, no React.
// Words follow GLOSSARY.md: Case, Job, Owner, Needs you, Urgency, Building.
import { isClosed } from '../../../../domain/jobs'
import { caseDueAt, type CaseJobRow, type CaseRow, type JobRow, type Urgency } from './cases'
import type { ConversationOwner } from './conversations'
import { isOverdue } from './jobs'
import { berlinTimeOnDay } from './time'

/** Where a case stands on the board. `resolved` is resolved before today: off the board, in the list on request. */
export type Stage = 'agent' | 'needs_you' | 'team' | 'guest' | 'resolved_today' | 'resolved'

/** The board's columns, left to right. */
export const BOARD_STAGES = ['agent', 'needs_you', 'team', 'guest', 'resolved_today'] as const satisfies readonly Stage[]

export const STAGE_LABEL: Record<Stage, string> = {
  agent: 'Agent handling',
  needs_you: 'Needs you',
  team: 'Waiting on a team',
  guest: 'Waiting on the guest',
  resolved_today: 'Resolved today',
  resolved: 'Resolved earlier',
}

/** The steps the guest follows on their request, in order. */
export type ProgressStepName = 'reported' | 'team_booked' | 'on_the_way' | 'fixed' | 'guest_confirmed'
export const PROGRESS_LABEL: Record<ProgressStepName, string> = {
  reported: 'Reported',
  team_booked: 'Team booked',
  on_the_way: 'On the way',
  fixed: 'Fixed',
  guest_confirmed: 'Guest confirmed',
}
/** `skipped`: the case needs no team (no job), so the guest never sees that step. */
export type ProgressStep = { step: ProgressStepName; state: 'done' | 'now' | 'todo' | 'skipped' }

/** One of the case's jobs, as a chip: team, status, due time. */
export type Ticket = {
  id: string
  teamId: string
  title: string
  status: JobRow['status']
  dueAt: string
  overdue: boolean
  /** The job also serves another case. */
  shared: boolean
}

/** Cases that share a job, and the building they are in. */
export type CaseGroup = {
  id: string
  buildingId: string | null
  caseIds: string[]
  /** The jobs the cases share. */
  jobIds: string[]
}

export type TrackedCase = {
  id: string
  title: string
  urgency: Urgency
  stage: Stage
  owner: ConversationOwner
  needsYouReason: CaseRow['needs_you_reason']
  reservationId: string | null
  guestName: string | null
  bookingCode: string | null
  unitId: string | null
  unitName: string | null
  buildingId: string | null
  openedAt: string
  /** The newest change to the case or any of its jobs. */
  lastChangeAt: string
  tickets: Ticket[]
  progress: ProgressStep[]
  group: CaseGroup | null
}

/** A building (or a property without buildings): its id is the properties row's resource_id. */
export type Building = { id: string; pmsId: string; name: string; ref: string }

/** Where a reservation stays: guest, unit, and the unit's building by pms id (units.parent_pms_id). */
export type StayPlace = { guestName: string; bookingCode: string; unitId: string; unitName: string; buildingPmsId: string | null }

export type TrackerInput = {
  cases: readonly CaseRow[]
  jobs: readonly JobRow[]
  caseJobs: readonly CaseJobRow[]
  stays: ReadonlyMap<string, StayPlace>
  buildings: readonly Building[]
  now: Date
}

/**
 * The stage of a case on the board:
 * - resolved: today (Berlin day) or earlier;
 * - Needs you: the agent handed it to a person, or a colleague holds the conversation;
 * - waiting on the guest: every job is done, the guest has not confirmed yet;
 * - waiting on a team: a team has taken up one of its open jobs (taken, booked, started);
 * - agent handling: everything else, the agent is still organising.
 */
export function caseStage(c: CaseRow, jobs: readonly JobRow[], now: Date): Stage {
  if (c.status === 'resolved') return new Date(c.resolved_at ?? c.updated_at) >= berlinTimeOnDay(now, 0) ? 'resolved_today' : 'resolved'
  if (c.status === 'needs_you' || c.taken_over_by_id !== null) return 'needs_you'
  if (c.status === 'waiting_on_guest') return 'guest'
  if (jobs.some((j) => !isClosed(j.status) && takenUp(j))) return 'team'
  return 'agent'
}

/** A team has the job in hand: someone holds it, it is booked, or work has started. */
function takenUp(j: JobRow): boolean {
  return j.held_by_id !== null || j.booked_for !== null || j.status === 'in_progress' || j.status === 'done'
}

const ON_THE_WAY: readonly (JobRow['stage'] & string)[] = ['en_route', 'on_site', 'in_progress', 'done']

/**
 * The guest's progress (reported, team booked, on the way, fixed, guest
 * confirmed), from the case and its jobs. Cancelled jobs do not count. The
 * first step not yet reached is the current one while the case is open.
 */
export function caseProgress(c: CaseRow, jobs: readonly JobRow[]): ProgressStep[] {
  const live = jobs.filter((j) => j.status !== 'cancelled')
  const hasJobs = live.length > 0
  const reached: Record<ProgressStepName, boolean | 'skipped'> = {
    reported: true,
    team_booked: hasJobs ? live.some(takenUp) : 'skipped',
    on_the_way: hasJobs ? live.some((j) => j.status === 'done' || (j.stage !== null && ON_THE_WAY.includes(j.stage))) : 'skipped',
    fixed: hasJobs ? live.every((j) => j.status === 'done') : c.status === 'waiting_on_guest' || c.status === 'resolved',
    guest_confirmed: c.guest_confirmed_at !== null,
  }
  let current = c.status !== 'resolved'
  return (Object.keys(PROGRESS_LABEL) as ProgressStepName[]).map((step) => {
    const r = reached[step]
    if (r === 'skipped') return { step, state: 'skipped' }
    if (r) return { step, state: 'done' }
    if (current) {
      current = false
      return { step, state: 'now' }
    }
    return { step, state: 'todo' }
  })
}

const STAGE_RANK: Record<Stage, number> = { needs_you: 0, agent: 1, team: 2, guest: 3, resolved_today: 4, resolved: 5 }
const URGENCY_RANK: Record<Urgency, number> = { urgent: 0, high: 1, medium: 2, low: 3 }
const TICKET_RANK = (t: Ticket) => (t.status === 'cancelled' ? 2 : t.status === 'done' ? 1 : 0)
const latest = (times: string[]) => times.reduce((a, b) => (new Date(b) > new Date(a) ? b : a))

type Sortable = { tracked: TrackedCase; due: number; closedAt: string }

/** The order of cases in a column and the list: open cases most urgent and earliest due first; resolved ones newest first. */
function byStageThenUrgency(a: Sortable, b: Sortable) {
  const [x, y] = [a.tracked, b.tracked]
  return (
    STAGE_RANK[x.stage] - STAGE_RANK[y.stage] ||
    (x.stage === 'resolved_today' || x.stage === 'resolved'
      ? new Date(b.closedAt).getTime() - new Date(a.closedAt).getTime()
      : URGENCY_RANK[x.urgency] - URGENCY_RANK[y.urgency] || a.due - b.due) ||
    x.id.localeCompare(y.id)
  )
}

/** Every case as the tracker shows it, in board order. */
export function trackCases(input: TrackerInput): TrackedCase[] {
  const jobsById = new Map(input.jobs.map((j) => [j.id, j]))
  const jobsOf = new Map<string, JobRow[]>()
  const casesOf = new Map<string, string[]>()
  for (const l of input.caseJobs) {
    const job = jobsById.get(l.job_id)
    if (!job) continue
    jobsOf.set(l.case_id, [...(jobsOf.get(l.case_id) ?? []), job])
    casesOf.set(l.job_id, [...(casesOf.get(l.job_id) ?? []), l.case_id])
  }
  const caseIds = new Set(input.cases.map((c) => c.id))
  const sharedJobs = new Set([...casesOf].filter(([, ids]) => ids.filter((id) => caseIds.has(id)).length > 1).map(([jobId]) => jobId))
  const byPms = new Map(input.buildings.map((b) => [b.pmsId, b]))
  const buildingOfCase = (c: CaseRow) => {
    const pms = c.reservation_resource_id ? input.stays.get(c.reservation_resource_id)?.buildingPmsId : null
    return pms ? (byPms.get(pms)?.id ?? null) : null
  }
  const groups = groupsOf(input.cases, jobsOf, sharedJobs, jobsById, buildingOfCase)

  return input.cases
    .map((c) => {
      const jobs = (jobsOf.get(c.id) ?? []).slice().sort((a, b) => a.due_at.localeCompare(b.due_at) || a.id.localeCompare(b.id))
      const stay = c.reservation_resource_id ? input.stays.get(c.reservation_resource_id) : undefined
      const tickets = jobs
        .map((j): Ticket => ({
          id: j.id,
          teamId: j.handed_to_id,
          title: j.title,
          status: j.status,
          dueAt: j.due_at,
          overdue: isOverdue(j, input.now),
          shared: sharedJobs.has(j.id),
        }))
        .sort((a, b) => TICKET_RANK(a) - TICKET_RANK(b))
      return {
        id: c.id,
        title: c.guest_title ?? c.title,
        urgency: c.urgency,
        stage: caseStage(c, jobs, input.now),
        owner: c.taken_over_by_id && c.status !== 'resolved' ? { kind: 'colleague', personId: c.taken_over_by_id } : { kind: 'agent' },
        needsYouReason: c.needs_you_reason,
        reservationId: c.reservation_resource_id,
        guestName: stay?.guestName ?? null,
        bookingCode: stay?.bookingCode ?? null,
        unitId: stay?.unitId ?? null,
        unitName: stay?.unitName ?? null,
        buildingId: buildingOfCase(c),
        openedAt: c.created_at,
        lastChangeAt: latest([c.updated_at, ...jobs.map((j) => j.updated_at)]),
        tickets,
        progress: caseProgress(c, jobs),
        group: groups.get(c.id) ?? null,
      } satisfies TrackedCase
    })
    .map((tracked, i) => ({ tracked, due: caseDueAt(input.cases[i]!).getTime(), closedAt: input.cases[i]!.resolved_at ?? input.cases[i]!.updated_at }))
    .sort(byStageThenUrgency)
    .map((s) => s.tracked)
}

/**
 * Cases that share a job go together, also through a chain (A shares with B,
 * B with C). The group is in the building of a shared multi-unit job, else
 * the building its first case is in.
 */
function groupsOf(
  cases: readonly CaseRow[],
  jobsOf: Map<string, JobRow[]>,
  sharedJobs: Set<string>,
  jobsById: Map<string, JobRow>,
  buildingOfCase: (c: CaseRow) => string | null,
): Map<string, CaseGroup> {
  const parent = new Map(cases.map((c) => [c.id, c.id]))
  const root = (id: string): string => {
    const p = parent.get(id)!
    return p === id ? id : root(p)
  }
  const firstCaseOfJob = new Map<string, string>()
  for (const c of cases) {
    for (const j of jobsOf.get(c.id) ?? []) {
      if (!sharedJobs.has(j.id)) continue
      const first = firstCaseOfJob.get(j.id)
      if (first === undefined) firstCaseOfJob.set(j.id, c.id)
      else parent.set(root(c.id), root(first))
    }
  }
  const members = new Map<string, CaseRow[]>()
  for (const c of cases) members.set(root(c.id), [...(members.get(root(c.id)) ?? []), c])

  const out = new Map<string, CaseGroup>()
  for (const group of members.values()) {
    if (group.length < 2) continue
    const sorted = group.slice().sort((a, b) => a.id.localeCompare(b.id))
    const jobIds = [...new Set(sorted.flatMap((c) => (jobsOf.get(c.id) ?? []).map((j) => j.id)).filter((id) => sharedJobs.has(id)))].sort()
    const jobBuilding = jobIds.map((id) => jobsById.get(id)?.property_resource_id).find((id) => id)
    const g: CaseGroup = {
      id: `group:${sorted[0]!.id}`,
      buildingId: jobBuilding ?? sorted.map(buildingOfCase).find((id) => id) ?? null,
      caseIds: sorted.map((c) => c.id),
      jobIds,
    }
    for (const c of sorted) out.set(c.id, g)
  }
  return out
}

/** What the tracker shows. `null` means any. */
export type TrackerFilter = {
  /** `current`: every case except those resolved before today. */
  stage: Stage | 'current' | 'all'
  teamId: string | null
  buildingId: string | null
  unitId: string | null
  urgency: Urgency | null
  /** `agent`, or the person id of the colleague who holds the conversation. */
  owner: string | null
  /** Guest name, booking code or case id. */
  query: string
}

export const ALL_CURRENT: TrackerFilter = { stage: 'current', teamId: null, buildingId: null, unitId: null, urgency: null, owner: null, query: '' }

/** Lower case, without accents, so "zielinska" finds Zielińska. */
const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()

/** The cases a filter lets through, in the same order. */
export function filterCases(list: readonly TrackedCase[], f: TrackerFilter): TrackedCase[] {
  const q = fold(f.query)
  return list.filter(
    (c) =>
      (f.stage === 'all' || (f.stage === 'current' ? c.stage !== 'resolved' : c.stage === f.stage)) &&
      (f.teamId === null || c.tickets.some((t) => t.teamId === f.teamId)) &&
      (f.buildingId === null || c.buildingId === f.buildingId || c.group?.buildingId === f.buildingId) &&
      (f.unitId === null || c.unitId === f.unitId) &&
      (f.urgency === null || c.urgency === f.urgency) &&
      (f.owner === null || (f.owner === 'agent' ? c.owner.kind === 'agent' : c.owner.kind === 'colleague' && c.owner.personId === f.owner)) &&
      (q === '' || [c.guestName, c.bookingCode, c.id].some((s) => s !== null && fold(s).includes(q))),
  )
}

/** The choices each filter offers: only values some case has, so no filter leads to an empty page. */
export function filterChoices(list: readonly TrackedCase[]): { teamIds: string[]; buildingIds: string[]; units: { id: string; name: string }[]; colleagueIds: string[] } {
  const units = new Map<string, string>()
  for (const c of list) if (c.unitId) units.set(c.unitId, c.unitName ?? c.unitId)
  const uniq = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => x !== null))].sort()
  return {
    teamIds: uniq(list.flatMap((c) => c.tickets.map((t) => t.teamId))),
    buildingIds: uniq(list.flatMap((c) => [c.buildingId, c.group?.buildingId ?? null])),
    units: [...units].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
    colleagueIds: uniq(list.map((c) => (c.owner.kind === 'colleague' ? c.owner.personId : null))),
  }
}

/** One entry in a board column or the list: a case on its own, or the cases that share a job, together. */
export type TrackerItem = { kind: 'case'; case: TrackedCase } | { kind: 'group'; group: CaseGroup; cases: TrackedCase[] }

/**
 * Puts the cases of one group together, where the first of them is, keeping
 * the order otherwise. Only the cases in `list` count, so a column shows the
 * part of a group that is in that column.
 */
export function withGroups(list: readonly TrackedCase[]): TrackerItem[] {
  const items: TrackerItem[] = []
  const placed = new Map<string, Extract<TrackerItem, { kind: 'group' }>>()
  for (const c of list) {
    if (!c.group) {
      items.push({ kind: 'case', case: c })
      continue
    }
    const item = placed.get(c.group.id)
    if (item) item.cases.push(c)
    else {
      const fresh = { kind: 'group' as const, group: c.group, cases: [c] }
      placed.set(c.group.id, fresh)
      items.push(fresh)
    }
  }
  return items
}

/** The board: one column per stage, cases sharing a job together within a column. */
export function boardColumns(list: readonly TrackedCase[]): { stage: (typeof BOARD_STAGES)[number]; count: number; items: TrackerItem[] }[] {
  return BOARD_STAGES.map((stage) => {
    const cases = list.filter((c) => c.stage === stage)
    return { stage, count: cases.length, items: withGroups(cases) }
  })
}

/** The sidebar number: cases not resolved. */
export function openCaseCount(cases: readonly Pick<CaseRow, 'status'>[]): number {
  return cases.filter((c) => c.status !== 'resolved').length
}
