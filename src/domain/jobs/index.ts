// Job rules: when a job is due, who may change it how, and what each change
// does. Pure: the web uses allowedChanges to show the right buttons, casework
// uses applyChange to enforce the same rules. Words follow GLOSSARY.md.
import type { Actor, DecisionOption, JobChange, JobUpdate, OwnerAnswer, Refusal } from '../events/index.ts'
import { answerBy, doneLine, offeredLine } from '../moves/index.ts'
import { atBerlin, berlinDate, whenForGuest } from '../time/index.ts'

export type Urgency = 'urgent' | 'high' | 'medium' | 'low'
export type JobKind = 'repair' | 'check' | 'cleaning' | 'bring_item' | 'move'
export type JobStatus = 'to_do' | 'in_progress' | 'waiting' | 'done' | 'cancelled'
export type WaitingFor = 'decision' | 'owner_consent' | 'parts' | 'building_management' | 'guest'
export type JobStage = 'accepted' | 'en_route' | 'on_site' | 'in_progress' | 'done'
export type OwnerConsent = 'asked' | 'given' | 'refused'
export type JobOutcome = 'fixed_on_site' | 'needs_technician' | 'needs_owner_ok' | 'needs_move'

/** A job as the rules see it. Times are ISO strings. */
export type JobState = {
  id: string
  kind: JobKind
  status: JobStatus
  waitingFor: WaitingFor | null
  stage: JobStage | null
  handedToId: string
  heldById: string | null
  dispatchedToId: string | null
  bookedFor: string | null
  decisionOptions: DecisionOption[] | null
  decision: string | null
  ownerConsent: OwnerConsent | null
  /** The option the flat's owner chose in writing; choosing it needs no further consent. */
  ownerChoice: string | null
  reportedAt: string | null
  checkedAt: string | null
}

/** The fields a change sets. Every key maps to a column of jobs; `addMember` adds a row to job_members. */
export type JobPatch = Partial<{
  handedToId: string
  heldById: string | null
  dispatchedToId: string | null
  bookedFor: string | null
  plannedFor: string
  status: JobStatus
  waitingFor: WaitingFor | null
  stage: JobStage | null
  decision: string | null
  decidedById: string | null
  decidedAt: string | null
  ownerConsent: OwnerConsent
  ownerConsentAt: string
  ownerChoice: string | null
  ownerSignedAs: string | null
  ownerCallAskedAt: string | null
  outcome: JobOutcome
  report: string | null
  reportedAt: string
  checkedById: string
  checkedAt: string
  urgency: Urgency
  dueAt: string
  cancelledAt: string
  cancelReason: string
  addMember: string
}>

/** What a change did, for the timeline: a summary for colleagues, and a line for the guest when they need to know. */
export type JobLine = { kind: string; summary: string; guestLine?: string }

export type ChangeResult = { ok: true; patch: JobPatch; line: JobLine } | { ok: false; refusal: Refusal }

/**
 * When a job of this urgency, opened at `from`, is due:
 * urgent at once, high within 2 hours, medium by the end of the working day
 * (18:00 in Berlin, and never sooner than 2 hours), low within 24 hours.
 */
export function dueAt(urgency: Urgency, from: Date): Date {
  const hours = (h: number) => new Date(from.getTime() + h * 3_600_000)
  switch (urgency) {
    case 'urgent':
      return from
    case 'high':
      return hours(2)
    case 'medium': {
      const endOfDay = atBerlin(berlinDate(from), '18:00')
      return endOfDay > hours(2) ? endOfDay : hours(2)
    }
    case 'low':
      return hours(24)
  }
}

/** A new job's status: waiting for Property Management to decide when it comes with options. */
export function openingStatus(hasOptions: boolean): Pick<JobState, 'status' | 'waitingFor'> {
  return hasOptions ? { status: 'waiting', waitingFor: 'decision' } : { status: 'to_do', waitingFor: null }
}

/**
 * An outside company offered times for a job (S01: "today 16:00 with the
 * weekend surcharge, or Monday 08:00"): the job waits for Property Management
 * to choose one. A job already decided, booked, waiting for the owner or done
 * is not reopened; one still waiting for a decision gets the latest offers.
 */
export function offerDecision(
  job: JobState,
  options: DecisionOption[],
): { ok: true; patch: { status: 'waiting'; waitingFor: 'decision'; decisionOptions: DecisionOption[] }; line: JobLine } | { ok: false; refusal: Refusal } {
  const conflict = (reason: string) => ({ ok: false as const, refusal: { code: 'conflict' as const, reason } })
  if (isClosed(job.status)) return { ok: false, refusal: closedRefusal(job.status) }
  if (job.kind === 'move') return conflict('a move job’s options are prepared in code, not offered by a partner')
  if (job.decision !== null || job.waitingFor === 'owner_consent') return conflict('the job is already decided')
  if (job.bookedFor !== null) return conflict('the job is already booked')
  return {
    ok: true,
    patch: { status: 'waiting', waitingFor: 'decision', decisionOptions: options },
    line: { kind: 'decision_offered', summary: `Waiting for a decision: ${options.map((o) => o.label).join(', or ')}` },
  }
}

/** Done or cancelled: nobody works on it any more, no timer runs for it, and its cases no longer wait for it. */
export const isClosed = (status: JobStatus) => status === 'done' || status === 'cancelled'

/** The job statuses that are closed, for queries (`status <> all(CLOSED_STATUSES)`). */
export const CLOSED_STATUSES: readonly JobStatus[] = ['done', 'cancelled']

/** Overdue is not stored: a job that is not closed after its due time. */
export const isOverdue = (job: { status: JobStatus; dueAt: string }, now: Date) =>
  !isClosed(job.status) && new Date(job.dueAt) < now

const closedRefusal = (status: JobStatus): Refusal => ({ code: 'conflict', reason: status === 'done' ? 'the job is done' : 'the job is cancelled' })

const refused = (code: Refusal['code'], reason: string): ChangeResult => ({ ok: false, refusal: { code, reason } })

type Who = Pick<Extract<Actor, { kind: 'colleague' }>, 'personId' | 'teamId' | 'role'> | null

const colleague = (actor: Actor): Who => (actor.kind === 'colleague' ? actor : null)

/**
 * Whether `actor` may make a change of this kind to the job as it stands, and
 * if not, why. Only the colleague who holds a job reports on it, plans it or
 * moves its stage; anyone in the team it is handed to may take it while
 * nobody holds it, decide it and check it.
 */
function mayChange(job: JobState, kind: JobChange['kind'], actor: Actor): Refusal | null {
  const who = colleague(actor)
  if (!who) return { code: 'not_allowed', reason: 'only a colleague changes a job' }
  if (isClosed(job.status)) return closedRefusal(job.status)
  const holder = job.heldById === who.personId
  const inTeam = job.handedToId === who.teamId
  const notHolder = { code: 'not_allowed', reason: 'only the colleague who holds the job can do this' } as const
  const waiting = job.status === 'waiting'
  // While the guest has the offer to answer, the job only changes by their answer (src/domain/moves).
  const forGuest: JobChange['kind'][] = ['report', 'wait', 'dispatch', 'stage', 'plan', 'check', 'ownerConsent', 'choose']
  if (job.waitingFor === 'guest' && forGuest.includes(kind)) return { code: 'conflict', reason: 'the guest has an offer to answer first' }

  switch (kind) {
    case 'take':
      if (!inTeam) return { code: 'not_allowed', reason: 'only the team the job is handed to can take it' }
      if (holder) return { code: 'conflict', reason: 'you already hold this job' }
      if (job.heldById) return { code: 'conflict', reason: 'a colleague holds this job; they can hand it over' }
      return null
    case 'handOver':
    case 'askToJoin':
    case 'plan':
    case 'report':
      return holder ? null : notHolder
    case 'handTo':
      return holder || (inTeam && !job.heldById) || who.role === 'admin'
        ? null
        : { code: 'not_allowed', reason: 'only the holder, or the team while nobody holds it, hands a job to another team' }
    case 'choose':
      if (job.waitingFor !== 'decision') return { code: 'conflict', reason: 'the job is not waiting for a decision' }
      return inTeam || holder ? null : { code: 'not_allowed', reason: 'only the team the job is handed to decides' }
    case 'ownerConsent':
      if (job.waitingFor !== 'owner_consent') return { code: 'conflict', reason: "the job is not waiting for the owner's consent" }
      return inTeam || holder ? null : { code: 'not_allowed', reason: "only the team the job is handed to records the owner's consent" }
    case 'askOwner':
      if (job.waitingFor !== 'decision') return { code: 'conflict', reason: 'the job is not waiting for a decision' }
      return inTeam || holder ? null : { code: 'not_allowed', reason: 'only the team the job is handed to asks the owner' }
    case 'dispatch':
      if (job.waitingFor === 'decision' || job.waitingFor === 'owner_consent') return { code: 'conflict', reason: 'decide first' }
      return holder || (inTeam && !job.heldById) ? null : notHolder
    case 'stage':
    case 'wait':
      if (!holder) return notHolder
      return waiting && kind === 'stage' ? { code: 'conflict', reason: 'the job is waiting' } : null
    case 'check':
      if (waiting) return { code: 'conflict', reason: 'the job is waiting' }
      return (inTeam || holder) && who.role === 'management'
        ? null
        : { code: 'not_allowed', reason: 'Property Management checks the work' }
  }
}

const KINDS: JobChange['kind'][] = ['take', 'handOver', 'handTo', 'askToJoin', 'choose', 'ownerConsent', 'askOwner', 'dispatch', 'plan', 'stage', 'wait', 'report', 'check']

/** The kinds of change `actor` may make to the job now: the buttons to show. */
export function allowedChanges(job: JobState, actor: Actor): JobChange['kind'][] {
  return KINDS.filter((kind) => mayChange(job, kind, actor) === null)
}

const DONE_LINE: Record<Exclude<JobKind, 'move'>, string> = {
  repair: 'The repair is done.',
  check: 'The check is done.',
  cleaning: 'The cleaning is done.',
  bring_item: 'It has been brought to you.',
}
/** What the guest reads when someone takes the job: the guest hears at once that a person has it. A move job tells the guest its offer instead. */
const TAKEN_LINE: Record<Exclude<JobKind, 'move'>, string> = {
  repair: 'A colleague from our local team has taken on your repair and is working on it.',
  check: 'A colleague from our local team has taken on your request and will check it.',
  cleaning: 'Our cleaning team has taken on your request.',
  bring_item: 'A colleague has taken on your request and will bring it to you.',
}
/** What the guest reads at each stage of the work. `accepted` is the take; `done` has its own line. */
const STAGE_LINE: Partial<Record<JobStage, string>> = {
  en_route: 'Someone from our team is on the way to you.',
  on_site: 'Someone from our team is on site.',
  in_progress: 'The work has started.',
}
const takenLineOf = (job: Pick<JobState, 'kind'>) => (job.kind === 'move' ? undefined : TAKEN_LINE[job.kind])

/** What the guest reads when the job is done. A move job's line depends on what was chosen (a flat, a hotel, a refund). */
const doneLineOf = (job: Pick<JobState, 'kind' | 'decision'>) => (job.kind === 'move' ? doneLine(job.decision) : DONE_LINE[job.kind])

/** A fresh question to the owner: their earlier answer no longer counts. */
const askingOwner = (at: string): JobPatch => ({
  status: 'waiting',
  waitingFor: 'owner_consent',
  ownerConsent: 'asked',
  ownerConsentAt: at,
  ownerChoice: null,
  ownerSignedAs: null,
  ownerCallAskedAt: null,
})

/** Whether the owner already agreed in writing to this option (to this one, or to whatever Property Management chooses). */
const ownerAgreedTo = (job: JobState, optionId: string) =>
  job.ownerConsent === 'given' && (job.ownerChoice === null || job.ownerChoice === optionId)

/** Deciding an option that needs no (more) consent: the job goes ahead, booked when an outside company and a time are set. */
function goAhead(job: JobState, option: DecisionOption, at: string, summary: string): { patch: JobPatch; line: JobLine } {
  const booked = job.dispatchedToId && option.when ? option.when : null
  return {
    patch: { status: 'in_progress', waitingFor: null, ...(booked ? { bookedFor: booked } : {}) },
    line: {
      kind: 'job_decided',
      summary,
      ...(booked ? { guestLine: `A technician comes ${whenForGuest(new Date(booked), new Date(at))}.` } : {}),
    },
  }
}

/**
 * Applies one change by `actor` at `at` (ISO), or refuses it. A job an
 * outside company was dispatched to is done only once Property Management
 * has checked it ("done means checked").
 */
export function applyChange(job: JobState, change: JobChange, actor: Actor, at: string): ChangeResult {
  const refusal = mayChange(job, change.kind, actor)
  if (refusal) return { ok: false, refusal }
  const me = (actor as Extract<Actor, { kind: 'colleague' }>).personId
  const holdIfFree: JobPatch = job.heldById ? {} : { heldById: me, stage: 'accepted' }
  const started: JobPatch = job.status === 'to_do' ? { status: 'in_progress' } : {}

  switch (change.kind) {
    case 'take': {
      const guestLine = takenLineOf(job)
      return { ok: true, patch: { heldById: me, stage: 'accepted' }, line: { kind: 'job_taken', summary: 'Took the job', ...(guestLine ? { guestLine } : {}) } }
    }
    case 'handOver':
      if (change.toPersonId === me) return refused('conflict', 'you already hold this job')
      return { ok: true, patch: { heldById: change.toPersonId, stage: null }, line: { kind: 'job_handed_over', summary: 'Handed the job to a colleague' } }
    case 'handTo':
      if (change.teamId === job.handedToId) return refused('conflict', 'the job is already handed to this team')
      return { ok: true, patch: { handedToId: change.teamId, heldById: null, stage: null }, line: { kind: 'job_handed_to', summary: 'Handed the job to another team' } }
    case 'askToJoin':
      if (change.personId === me) return refused('conflict', 'you hold this job')
      return { ok: true, patch: { addMember: change.personId }, line: { kind: 'job_member_asked', summary: 'Asked a colleague to join' } }
    case 'choose': {
      const option = job.decisionOptions?.find((o) => o.id === change.optionId)
      if (!option) return refused('not_found', `no option ${change.optionId}`)
      const decided: JobPatch = { decision: option.id, decidedById: me, decidedAt: at, ...holdIfFree }
      // A move job: the chosen option becomes the guest's one offer, and the job waits for their yes or no.
      if (job.kind === 'move') {
        if (!option.offer) return refused('conflict', 'this option has nothing to offer the guest')
        return {
          ok: true,
          patch: { ...decided, status: 'waiting', waitingFor: 'guest' },
          line: { kind: 'job_decided', summary: `Chose: ${option.label}, offered to the guest`, guestLine: offeredLine(option.offer, answerBy(new Date(at))) },
        }
      }
      if (option.needsOwnerConsent && !ownerAgreedTo(job, option.id)) {
        return {
          ok: true,
          patch: { ...decided, ...askingOwner(at) },
          line: { kind: 'job_decided', summary: `Chose: ${option.label}, waiting for the owner's consent` },
        }
      }
      const ahead = goAhead(job, option, at, `Chose: ${option.label}${job.ownerChoice === option.id ? ", as the owner chose in writing" : ''}`)
      return { ok: true, patch: { ...decided, ...ahead.patch }, line: ahead.line }
    }
    case 'ownerConsent':
      if (change.consent === 'asked') return refused('conflict', "the owner's consent is already asked")
      if (change.consent === 'given') {
        // Asked before anything was chosen: the decision is Property Management's again, with the owner's OK.
        if (job.decision === null) {
          return { ok: true, patch: { ownerConsent: 'given', ownerConsentAt: at, waitingFor: 'decision' }, line: { kind: 'owner_consent_given', summary: 'The owner agreed; decide now' } }
        }
        const option = job.decisionOptions?.find((o) => o.id === job.decision)
        if (option) {
          const ahead = goAhead(job, option, at, 'The owner agreed in writing')
          return { ok: true, patch: { ownerConsent: 'given', ownerConsentAt: at, ...ahead.patch }, line: { ...ahead.line, kind: 'owner_consent_given' } }
        }
        return { ok: true, patch: { ownerConsent: 'given', ownerConsentAt: at, status: 'in_progress', waitingFor: null }, line: { kind: 'owner_consent_given', summary: 'The owner agreed in writing' } }
      }
      return {
        ok: true,
        patch: { ownerConsent: 'refused', ownerConsentAt: at, ownerChoice: null, waitingFor: 'decision', decision: null, decidedById: null, decidedAt: null },
        line: { kind: 'owner_consent_refused', summary: 'The owner refused; decide again' },
      }
    case 'askOwner':
      return { ok: true, patch: askingOwner(at), line: { kind: 'owner_consent_asked', summary: "Asked the owner to choose, in writing" } }
    case 'dispatch':
      return {
        ok: true,
        patch: { dispatchedToId: change.toId, bookedFor: change.bookedFor ?? null, ...holdIfFree, ...started },
        line: {
          kind: 'job_dispatched',
          summary: 'Dispatched to an outside company',
          ...(change.bookedFor ? { guestLine: `A technician comes ${whenForGuest(new Date(change.bookedFor), new Date(at))}.` } : {}),
        },
      }
    case 'plan':
      return { ok: true, patch: { plannedFor: change.plannedFor }, line: { kind: 'job_planned', summary: 'Planned the visit' } }
    case 'stage':
      if (change.stage === 'done') {
        if (job.dispatchedToId) return refused('conflict', 'a dispatched job is done once Property Management has checked it')
        return { ok: true, patch: { stage: 'done', status: 'done' }, line: { kind: 'job_done', summary: 'Done', guestLine: doneLineOf(job) } }
      }
      return {
        ok: true,
        patch: { stage: change.stage, ...started },
        line: { kind: 'job_stage_changed', summary: `Stage: ${change.stage.replace('_', ' ')}`, ...(STAGE_LINE[change.stage] ? { guestLine: STAGE_LINE[change.stage] } : {}) },
      }
    case 'wait':
      if (change.for === 'decision') return refused('conflict', 'only the agent prepares a decision, with options')
      if (change.for === 'guest') return refused('conflict', 'a job waits for the guest only while they have an offer to answer')
      return {
        ok: true,
        patch: { status: 'waiting', waitingFor: change.for, ...(change.for === 'owner_consent' ? askingOwner(at) : {}) },
        line: { kind: 'job_waiting', summary: `Waiting for ${change.for.replace('_', ' ')}` },
      }
    case 'report': {
      // Waiting for parts or building management ends when the holder reports back.
      const resumed: JobPatch =
        job.waitingFor === 'parts' || job.waitingFor === 'building_management' ? { status: 'in_progress', waitingFor: null } : {}
      const reported: JobPatch = { outcome: change.outcome, report: change.report ?? null, reportedAt: at, ...resumed }
      if (change.outcome === 'fixed_on_site' && !job.dispatchedToId) {
        return { ok: true, patch: { ...reported, status: 'done', waitingFor: null, stage: 'done' }, line: { kind: 'job_done', summary: 'Fixed on site', guestLine: doneLineOf(job) } }
      }
      if (change.outcome === 'needs_owner_ok') {
        return { ok: true, patch: { ...reported, ...askingOwner(at) }, line: { kind: 'job_reported', summary: "Reported: needs the owner's consent" } }
      }
      return { ok: true, patch: reported, line: { kind: 'job_reported', summary: `Reported: ${change.outcome.replaceAll('_', ' ')}` } }
    }
    case 'check':
      return {
        ok: true,
        patch: { checkedById: me, checkedAt: at, status: 'done', waitingFor: null, stage: job.heldById ? 'done' : null },
        line: { kind: 'job_checked', summary: 'Checked by Property Management', guestLine: doneLineOf(job) },
      }
  }
}

/** A job as the agent's updates see it: the job rules' view plus its urgency and due time. */
export type AgentJobState = JobState & { urgency: Urgency; dueAt: string }

const URGENCY_RANK: Record<Urgency, number> = { low: 0, medium: 1, high: 2, urgent: 3 }
const because = (reason: string | undefined) => (reason ? `: ${reason}` : '')

/**
 * One update the agent (or a workflow step, as the agent) makes to a job, at
 * `at` (ISO), or why not. A closed job (done or cancelled) is not changed.
 *
 * - handTo: to another team; nobody holds it then, the new team takes it.
 * - urgency: raise or lower; the due time follows from the new urgency, from now.
 * - due: move the due time, never into the past.
 * - cancel: the work is no longer needed, with the reason. Casework also
 *   refuses it for a job that serves other open cases.
 * - close: work the agent finished itself (the guest fixed it with its help).
 * - handTo, cancel and close are for work nobody has in hand yet: not a job a
 *   colleague holds (they decide), one an outside company was dispatched to
 *   (done means checked), or one waiting for a decision or consent. A move is
 *   the guest's own request: the guest's word ends it, so the agent may cancel
 *   it at any point (an offer waiting for their answer, or a move under way).
 * - link: serve one more case; the job itself does not change (casework checks the case).
 *
 * `by`: 'colleague' when a person makes the change through the same path
 * (Undo of the agent's action): they decide, so work in hand does not stop them.
 */
export function updateByAgent(job: AgentJobState, update: JobUpdate, at: string, by: 'agent' | 'colleague' = 'agent'): ChangeResult {
  if (isClosed(job.status)) return { ok: false, refusal: closedRefusal(job.status) }
  const guestsCall = update.kind === 'cancel' && (job.waitingFor === 'guest' || job.kind === 'move')
  if (by === 'agent' && (update.kind === 'handTo' || update.kind === 'cancel' || update.kind === 'close') && !guestsCall) {
    if (job.heldById) return refused('not_allowed', 'a colleague holds this job; they decide')
    if (job.dispatchedToId) return refused('conflict', 'an outside company works on this job')
    if (job.status === 'waiting') return refused('conflict', 'the job is waiting')
  }
  switch (update.kind) {
    case 'handTo':
      if (update.teamId === job.handedToId) return refused('conflict', 'the job is already handed to this team')
      return {
        ok: true,
        patch: { handedToId: update.teamId, heldById: null, stage: null },
        line: { kind: 'job_handed_to', summary: `Handed to another team${because(update.reason)}` },
      }
    case 'urgency': {
      if (update.urgency === job.urgency) return refused('conflict', `the job is already ${job.urgency}`)
      const raised = URGENCY_RANK[update.urgency] > URGENCY_RANK[job.urgency]
      return {
        ok: true,
        patch: { urgency: update.urgency, dueAt: dueAt(update.urgency, new Date(at)).toISOString() },
        line: { kind: 'job_urgency_changed', summary: `Urgency ${raised ? 'raised' : 'lowered'} to ${update.urgency} (was ${job.urgency})${because(update.reason)}` },
      }
    }
    case 'due':
      if (new Date(update.dueAt) <= new Date(at)) return refused('conflict', 'the new due time has passed already')
      if (new Date(update.dueAt).getTime() === new Date(job.dueAt).getTime()) return refused('conflict', 'the job is due then already')
      return {
        ok: true,
        patch: { dueAt: new Date(update.dueAt).toISOString() },
        line: { kind: 'job_due_moved', summary: `Due time moved${because(update.reason)}` },
      }
    case 'cancel':
      return {
        ok: true,
        patch: { status: 'cancelled', waitingFor: null, cancelledAt: at, cancelReason: update.reason },
        line: { kind: 'job_cancelled', summary: `Cancelled: ${update.reason}` },
      }
    case 'close':
      return {
        ok: true,
        patch: { status: 'done', waitingFor: null, outcome: 'fixed_on_site', report: update.report, reportedAt: at },
        line: { kind: 'job_closed', summary: `Closed by the agent: ${update.report}` },
      }
    case 'link':
      return { ok: true, patch: {}, line: { kind: 'job_linked', summary: `Linked to ${update.caseId}` } }
  }
}

/**
 * The flat's owner answers a consent request, signed `signedAs`, at `at`
 * (ISO). Casework checks the job is on one of the owner's flats.
 *
 * - choose: the owner agrees in writing to one option. If Property Management
 *   already chose that one, the job goes ahead. Otherwise the decision is
 *   theirs again (Decisions), and choosing the owner's option needs no
 *   further consent.
 * - call: the owner wants Property Management to call first; the job keeps
 *   waiting for the owner.
 */
export function answerByOwner(job: JobState, answer: OwnerAnswer, signedAs: string, at: string): ChangeResult {
  if (isClosed(job.status)) return { ok: false, refusal: closedRefusal(job.status) }
  if (job.waitingFor !== 'owner_consent') return refused('conflict', 'nothing on this job waits for your answer')
  if (answer.kind === 'call') {
    return {
      ok: true,
      patch: { ownerCallAskedAt: at, ownerSignedAs: signedAs },
      line: { kind: 'owner_asked_call', summary: `${signedAs} asks Property Management to call before deciding` },
    }
  }
  const option = job.decisionOptions?.find((o) => o.id === answer.optionId)
  if (!option) return refused('not_found', `no option ${answer.optionId}`)
  const signed: JobPatch = { ownerConsent: 'given', ownerConsentAt: at, ownerChoice: option.id, ownerSignedAs: signedAs }
  if (job.decision === option.id) {
    const ahead = goAhead(job, option, at, `${signedAs} agreed in writing to ${option.label}`)
    return { ok: true, patch: { ...signed, ...ahead.patch }, line: { ...ahead.line, kind: 'owner_consent_given' } }
  }
  return {
    ok: true,
    patch: { ...signed, waitingFor: 'decision', decision: null, decidedById: null, decidedAt: null },
    line: { kind: 'owner_consent_given', summary: `${signedAs} chose in writing: ${option.label}. Decide now` },
  }
}
