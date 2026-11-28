// Jobs: opening them, linking them to cases, and every change to them, under
// the job rules in src/domain/jobs. A job's guest-visible lines reach the
// guests of every case it serves.
import type { DecisionOption, JobChange, JobDraft, JobUpdate, Refusal } from '../../../domain/events/index.ts'
import { caseStatus, type CaseStatus } from '../../../domain/cases/index.ts'
import { answerByOwner, applyChange, dueAt, isClosed, openingStatus, updateByAgent, type AgentJobState, type ChangeResult, type JobPatch, type JobState } from '../../../domain/jobs/index.ts'
import { queueUrgentJobAlert } from '../../dispatch/index.ts'
import type { Tx } from '../../postgres/index.ts'
import { actorRow, type Ctx, type EventOf } from './context.ts'
import { refuse } from './outcome.ts'
import { draftFromCase } from './draft.ts'
import { endRunningRun, resumeRunWaitingFor } from './run-store.ts'
import { checkMoveChoice, offerChosen, refundToFinOps, withdrawOffers } from './moves.ts'
import { insertEvent, type ActorRow } from './store.ts'

const OPENED_LINE: Record<JobDraft['kind'], string> = {
  repair: 'We are arranging a repair.',
  check: 'We are sending someone to check.',
  cleaning: 'We are arranging a cleaning.',
  bring_item: 'We are arranging to bring it to you.',
  move: 'We are looking for another place for you to stay.',
}

/**
 * Opens a job for the cases it serves, due by its urgency, waiting for a
 * decision when it comes with options. Writes the timeline: an internal line,
 * and the guest line when the job serves at least one case.
 */
export async function createJob(
  ctx: Ctx,
  input: {
    draft: JobDraft
    caseIds: string[]
    actor: ActorRow
    guestLine?: { caseId: string; text: string }
    /** False: the guests are not told the job was opened (e.g. lock batteries changed before they arrive). */
    tellGuest?: boolean
    data?: Record<string, unknown>
    /** false: the caller texts the colleague on call itself (e.g. the lock battery job). */
    alertOnCall?: boolean
  },
): Promise<string> {
  const { tx, stamp } = ctx
  const { draft } = input
  const at = stamp()
  const target = draft.target
  const opening = openingStatus(Boolean(draft.decisionOptions))
  const [row] = await tx<{ id: string }[]>`
    insert into jobs (kind, title, details, scope, reservation_resource_id, unit_resource_id, property_resource_id,
                      handed_to_id, dispatched_to_id, follows_job_id, urgency, due_at, status, waiting_for,
                      decision_options, created_at, updated_at)
    values (${draft.kind}, ${draft.title}, ${draft.details ?? null}, ${target.scope},
            ${target.scope === 'reservation' ? target.reservationId : null},
            ${target.scope === 'unit' ? target.unitId : null},
            ${target.scope === 'multi_unit' ? target.propertyId : null},
            ${draft.handedToId}, ${draft.dispatchedToId ?? null}, ${draft.followsJobId ?? null}, ${draft.urgency},
            ${dueAt(draft.urgency, new Date(ctx.event.at))}, ${opening.status}, ${opening.waitingFor},
            ${draft.decisionOptions ? tx.json(draft.decisionOptions as never) : null}, ${at}, ${at})
    returning id`
  const jobId = row.id
  ctx.out.changedJob(jobId)
  await insertEvent(
    tx,
    { jobId, kind: 'job_opened', actor: input.actor, visibility: 'internal', summary: `Opened: ${draft.title}`, data: { urgency: draft.urgency, caseIds: input.caseIds, ...input.data, ...(input.tellGuest === false ? { tellGuest: false } : {}) } },
    at,
  )
  await linkJob(ctx, jobId, input.caseIds)
  // An urgent job texts the colleague on call, in this transaction (sent by the dispatch worker).
  if (input.alertOnCall !== false) await queueUrgentJobAlert(tx, jobId, new Date(ctx.event.at))
  // Each guest reads it on their own request. Only the case the agent works on
  // may get the agent's own words; every other guest gets the fixed line.
  for (const caseId of input.tellGuest === false ? [] : input.caseIds) {
    const guestLine = input.guestLine?.caseId === caseId ? input.guestLine.text : OPENED_LINE[draft.kind]
    await insertEvent(tx, { caseId, jobId, kind: 'job_opened', actor: input.actor, visibility: 'guest', guestLine }, stamp())
  }
  return jobId
}

/** Links a job to more cases; a link that exists already is kept as is. */
export async function linkJob(ctx: Ctx, jobId: string, caseIds: string[]) {
  for (const caseId of caseIds) {
    await ctx.tx`insert into case_jobs (case_id, job_id, created_at) values (${caseId}, ${jobId}, ${ctx.stamp()}) on conflict do nothing`
    // A case is never less urgent than the work open for it (urgent sorts first in the enum). Another
    // guest's case that another event holds right now is skipped, as refreshCase does, so two events never wait on each other.
    await ctx.tx`
      update cases c set urgency = j.urgency from jobs j
      where j.id = ${jobId} and c.urgency > j.urgency
        and c.id = (select id from cases where id = ${caseId} for no key update skip locked)`
    ctx.out.changedCase(caseId)
  }
  if (caseIds.length) ctx.out.changedJob(jobId)
}

/** Was the job opened without telling the guests (createJob with tellGuest: false)? */
async function isQuiet(tx: Tx, jobId: string): Promise<boolean> {
  const [row] = await tx`
    select 1 from events where job_id = ${jobId} and kind = 'job_opened' and (data ->> 'tellGuest') = 'false' limit 1`
  return Boolean(row)
}

/** The cases a job serves that are not resolved yet. */
export async function openCasesOf(tx: Tx, jobId: string): Promise<string[]> {
  const rows = await tx<{ id: string }[]>`
    select c.id from case_jobs cj join cases c on c.id = cj.case_id
    where cj.job_id = ${jobId} and c.status <> 'resolved' order by c.id`
  return rows.map((r) => r.id)
}

/**
 * Works out a case's status again (rule in src/domain/cases) and stores it.
 * Resolving tells the guest. Answers the status before and after, or null
 * when `skipLocked` and another event holds the case (it works the status out
 * itself).
 */
export async function refreshCase(
  ctx: Ctx,
  caseId: string,
  options: { skipLocked?: boolean } = {},
): Promise<{ before: CaseStatus; after: CaseStatus } | null> {
  const [kase] = options.skipLocked
    ? await ctx.tx<{ status: CaseStatus; guest_confirmed: boolean }[]>`
        select status, guest_confirmed_at is not null as guest_confirmed from cases where id = ${caseId} for no key update skip locked`
    : await ctx.tx<{ status: CaseStatus; guest_confirmed: boolean }[]>`
        select status, guest_confirmed_at is not null as guest_confirmed from cases where id = ${caseId} for no key update`
  if (!kase) return null
  const jobs = await ctx.tx<{ status: JobState['status'] }[]>`
    select j.status from case_jobs cj join jobs j on j.id = cj.job_id where cj.case_id = ${caseId}`
  const after = caseStatus({ current: kase.status, jobs: jobs.map((j) => j.status), guestConfirmed: kase.guest_confirmed })
  if (after !== kase.status) {
    const at = ctx.stamp()
    await ctx.tx`update cases set status = ${after}, resolved_at = ${after === 'resolved' ? at : null} where id = ${caseId}`
    ctx.out.changedCase(caseId)
    if (after === 'resolved') {
      await insertEvent(ctx.tx, { caseId, kind: 'case_resolved', actor: { kind: 'agent' }, visibility: 'internal', summary: 'Resolved: every job done and the guest confirmed' }, at)
      await insertEvent(ctx.tx, { caseId, kind: 'case_resolved', actor: { kind: 'agent' }, visibility: 'guest', guestLine: 'Your request is resolved.' }, ctx.stamp())
      await endRunningRun(ctx.tx, { caseId, status: 'stopped', why: 'the case is resolved' }, ctx.stamp)
      // No workflow fit this case: the agent drafts one from what it did, for an admin to approve.
      await draftFromCase(ctx, caseId)
    }
  }
  return { before: kase.status, after }
}

type JobRow = {
  id: string
  kind: JobState['kind']
  status: JobState['status']
  waiting_for: JobState['waitingFor']
  stage: JobState['stage']
  handed_to_id: string
  held_by_id: string | null
  dispatched_to_id: string | null
  booked_for: Date | null
  decision_options: DecisionOption[] | null
  decision: string | null
  owner_consent: JobState['ownerConsent']
  owner_choice: string | null
  reported_at: Date | null
  checked_at: Date | null
  title: string
  urgency: AgentJobState['urgency']
  due_at: Date
}

const iso = (d: Date | null) => (d ? d.toISOString() : null)

/** The job, locked until the transaction ends, as the job rules see it. */
export async function lockJob(tx: Tx, jobId: string): Promise<(AgentJobState & { title: string }) | undefined> {
  const [r] = await tx<JobRow[]>`
    select id, kind, status, waiting_for, stage, handed_to_id, held_by_id, dispatched_to_id, booked_for,
           decision_options, decision, owner_consent, owner_choice, reported_at, checked_at, title, urgency, due_at
    from jobs where id = ${jobId} for no key update`
  if (!r) return undefined
  return {
    id: r.id,
    kind: r.kind,
    status: r.status,
    waitingFor: r.waiting_for,
    stage: r.stage,
    handedToId: r.handed_to_id,
    heldById: r.held_by_id,
    dispatchedToId: r.dispatched_to_id,
    bookedFor: iso(r.booked_for),
    decisionOptions: r.decision_options,
    decision: r.decision,
    ownerConsent: r.owner_consent,
    ownerChoice: r.owner_choice,
    reportedAt: iso(r.reported_at),
    checkedAt: iso(r.checked_at),
    title: r.title,
    urgency: r.urgency,
    dueAt: r.due_at.toISOString(),
  }
}

const COLUMNS: Record<Exclude<keyof JobPatch, 'addMember'>, string> = {
  handedToId: 'handed_to_id',
  heldById: 'held_by_id',
  dispatchedToId: 'dispatched_to_id',
  bookedFor: 'booked_for',
  plannedFor: 'planned_for',
  status: 'status',
  waitingFor: 'waiting_for',
  stage: 'stage',
  decision: 'decision',
  decidedById: 'decided_by_id',
  decidedAt: 'decided_at',
  ownerConsent: 'owner_consent',
  ownerConsentAt: 'owner_consent_at',
  ownerChoice: 'owner_choice',
  ownerSignedAs: 'owner_signed_as',
  ownerCallAskedAt: 'owner_call_asked_at',
  outcome: 'outcome',
  report: 'report',
  reportedAt: 'reported_at',
  checkedById: 'checked_by_id',
  checkedAt: 'checked_at',
  urgency: 'urgency',
  dueAt: 'due_at',
  cancelledAt: 'cancelled_at',
  cancelReason: 'cancel_reason',
}

/** Writes a change's patch to the job (and job_members). */
async function writePatch(tx: Tx, jobId: string, patch: JobPatch) {
  const { addMember, ...fields } = patch
  const columns = Object.fromEntries(Object.entries(fields).map(([k, v]) => [COLUMNS[k as keyof typeof COLUMNS], v]))
  if (Object.keys(columns).length) await tx`update jobs set ${tx(columns as never)} where id = ${jobId}`
  if (addMember) await tx`insert into job_members (job_id, person_id) values (${jobId}, ${addMember}) on conflict do nothing`
}

/** Is `personId` a person of one of these types, and (when given) in this team? */
async function isPerson(tx: Tx, personId: string, types: string[], teamId?: string) {
  const [row] = await tx`
    select 1 from people where id = ${personId} and type = any(${types})
      and (${teamId ?? null}::text is null or parent_id = ${teamId ?? null})`
  return Boolean(row)
}

/** Checks the people a change names exist and fit: a colleague in the job's team, a team, an outside company. */
async function checkPeople(tx: Tx, job: JobState, change: EventOf<'job.changed'>['change']) {
  switch (change.kind) {
    case 'handOver':
      if (!(await isPerson(tx, change.toPersonId, ['Employee'], job.handedToId))) refuse('not_found', 'no colleague with this id in the team the job is handed to')
      return
    case 'askToJoin':
      if (!(await isPerson(tx, change.personId, ['Employee']))) refuse('not_found', 'no colleague with this id')
      return
    case 'handTo':
      if (!(await isPerson(tx, change.teamId, ['Team']))) refuse('not_found', 'no team with this id')
      return
    case 'dispatch':
      if (!(await isPerson(tx, change.toId, ['Technician', 'Team', 'Cleaner']))) refuse('not_found', 'no outside company with this id')
      return
  }
}

/** A colleague opens a job, for the cases it serves. */
export async function jobOpened(ctx: Ctx<EventOf<'job.opened'>>) {
  const { tx, event } = ctx
  const caseIds = [...new Set(event.caseIds)]
  const found = await tx<{ id: string }[]>`
    select id from cases where id = any(${caseIds}) and status <> 'resolved' order by id for no key update`
  if (found.length !== caseIds.length) refuse('not_found', 'every case must exist and be open')
  if (!(await isPerson(tx, event.job.handedToId, ['Team']))) refuse('not_found', 'a job is handed to a team')
  if (event.job.dispatchedToId && !(await isPerson(tx, event.job.dispatchedToId, ['Technician', 'Team', 'Cleaner']))) {
    refuse('not_found', 'no outside company with this id')
  }
  await createJob(ctx, { draft: event.job, caseIds, actor: actorRow(event.actor) })
  for (const caseId of caseIds) await refreshCase(ctx, caseId)
}

/** What to do for each case a changed job serves: the agent tells the guest, or drafts it for the colleague. */
export type OnJobUpdate = (ctx: Ctx, caseId: string, update: { jobTitle: string; guestLine: string | null; allJobsDone: boolean }) => Promise<void>

/** A job moves on, under the job rules. The cases it serves are worked out again, and their guests told what they need to know. */
export async function jobChanged(ctx: Ctx<EventOf<'job.changed'>>, onUpdate: OnJobUpdate) {
  return changeJob(ctx, ctx.event.jobId, ctx.event.change, onUpdate)
}

/** One change to a job by the event's sender, under the job rules (also the calendar's Relocate choosing the flat it held). */
export async function changeJob(ctx: Ctx, jobId: string, change: JobChange, onUpdate: OnJobUpdate) {
  const { tx, event } = ctx
  const job = await lockJob(tx, jobId)
  if (!job) return refuse('not_found', `no job ${jobId}`)
  const at = ctx.stamp()
  const result = applyChange(job, change, event.actor, at.toISOString())
  if (!result.ok) return refuse(result.refusal.code, result.refusal.reason)
  await checkPeople(tx, job, change)
  const moveChoice = job.kind === 'move' && change.kind === 'choose' ? change.optionId : null
  if (moveChoice) await checkMoveChoice(ctx, job, moveChoice, at)
  // A move job's choice becomes the guest's offer, written with the job's own line.
  await applyToJob(ctx, job, result, at, { change }, onUpdate, moveChoice ? () => offerChosen(ctx, job, moveChoice, at) : undefined)
  // Guest Experience's "Refund sent" on a move job: the refund the guest said yes to goes to FinOps.
  if (job.kind === 'move' && result.patch.status === 'done') await refundToFinOps(ctx, job.id)
}

/** Is the job about one of this owner's flats (the unit it covers, or the unit of the stay it covers)? */
async function isOwnersJob(tx: Tx, jobId: string, ownerId: string): Promise<boolean> {
  const [row] = await tx`
    select 1 from jobs j
    where j.id = ${jobId} and private.job_unit_id(j) in (select private.units_of_owner(${ownerId}))`
  return Boolean(row)
}

/**
 * A flat's owner answers a consent request (S01: Frau Weiß chooses "Repair
 * Monday" for the boiler in Loft 31), under the job rules (answerByOwner). A
 * job that is not on one of their flats does not exist for them.
 */
export async function ownerAnswered(ctx: Ctx<EventOf<'owner.answered'>>, onUpdate: OnJobUpdate) {
  const { tx, event } = ctx
  if (event.actor.kind !== 'owner') return refuse('not_allowed', 'only the flat\'s owner answers')
  if (!(await isOwnersJob(tx, event.jobId, event.actor.personId))) return refuse('not_found', `no job ${event.jobId}`)
  const job = await lockJob(tx, event.jobId)
  if (!job) return refuse('not_found', `no job ${event.jobId}`)
  const at = ctx.stamp()
  const result = answerByOwner(job, event.answer, event.signedAs, at.toISOString())
  if (!result.ok) return refuse(result.refusal.code, result.refusal.reason)
  await applyToJob(ctx, job, result, at, { answer: event.answer, signedAs: event.signedAs }, onUpdate)
}

/** Writes an accepted change to the job and its timeline, works out its cases again and tells their guests what they need to know. */
async function applyToJob(
  ctx: Ctx,
  job: AgentJobState & { title: string },
  result: Extract<ChangeResult, { ok: true }>,
  at: Date,
  data: Record<string, unknown>,
  onUpdate: OnJobUpdate,
  /** Runs right after the job's own line, before the cases are worked out again. */
  afterWrite?: () => Promise<void>,
) {
  const { tx, event } = ctx
  await writePatch(tx, job.id, result.patch)
  ctx.out.changedJob(job.id)

  const actor = actorRow(event.actor)
  await insertEvent(tx, { jobId: job.id, kind: result.line.kind, actor, visibility: 'internal', summary: result.line.summary, data }, at)
  if (afterWrite) await afterWrite()
  const cases = await openCasesOf(tx, job.id)
  // A job the guests were not told about stays quiet as it moves on (S02: the lock batteries).
  const guestLine = result.line.guestLine && !(await isQuiet(tx, job.id)) ? result.line.guestLine : null
  if (guestLine && cases.length) {
    await insertEvent(tx, { jobId: job.id, kind: result.line.kind, actor: { kind: 'system' }, visibility: 'guest', guestLine }, ctx.stamp())
  }
  for (const caseId of cases) {
    const { before, after } = (await refreshCase(ctx, caseId))!
    const allJobsDone = after === 'waiting_on_guest' && before !== 'waiting_on_guest'
    if (guestLine || allJobsDone) {
      await onUpdate(ctx, caseId, { jobTitle: job.title, guestLine, allJobsDone })
    }
  }
}

/** Is the case open, and is its stay in the place the job covers (the reservation, the unit, or a unit in the building or property)? */
async function caseFitsJob(tx: Tx, caseId: string, jobId: string): Promise<boolean> {
  const [row] = await tx`
    select 1 from cases c
    join reservations r on r.resource_id = c.reservation_resource_id
    join units u on u.resource_id = r.unit_resource_id
    join jobs j on j.id = ${jobId}
    left join properties p on p.resource_id = j.property_resource_id
    where c.id = ${caseId} and c.status <> 'resolved'
      and case j.scope
        when 'reservation' then j.reservation_resource_id = r.resource_id
        when 'unit' then j.unit_resource_id = u.resource_id
        else p.pms_id is not null and (u.parent_pms_id = p.pms_id or u.parent_pms_id like p.pms_id || '.%')
      end`
  return Boolean(row)
}

/**
 * One update to a job by the agent, or by a workflow step acting as the agent
 * (package 12a's "update a ticket"): hand to another team, raise or lower the
 * urgency, move the due time, cancel, close work the agent finished itself,
 * link to one more case. Rules in src/domain/jobs (updateByAgent).
 *
 * Writes the change on the job's timeline and on the timeline of every open
 * case it serves (internal), works those cases out again, and alerts the team
 * that now holds the job: an urgent job handed to a team, or raised to urgent,
 * texts that team's colleague on call outside office hours. Otherwise the team
 * sees it live on its board.
 *
 * `ownCaseId`: the case the caller works on and has locked; any other case is
 * worked out only when no other event holds it. Answers null when done, or why
 * not; on a refusal nothing was written.
 */
export async function updateJob(
  ctx: Ctx,
  input: { jobId: string; update: JobUpdate; actor: ActorRow; ownCaseId?: string | null; by?: 'agent' | 'colleague' },
): Promise<Refusal | null> {
  const { tx } = ctx
  const { update } = input
  const job = await lockJob(tx, input.jobId)
  if (!job) return { code: 'not_found', reason: `no job ${input.jobId}` }
  const at = ctx.stamp()
  const result = updateByAgent(job, update, at.toISOString(), input.by)
  if (!result.ok) return result.refusal
  if (update.kind === 'handTo' && !(await isPerson(tx, update.teamId, ['Team']))) return { code: 'not_found', reason: 'no team with this id' }
  if (update.kind === 'cancel') {
    // Work other guests still wait for is not cancelled from one case.
    const others = (await openCasesOf(tx, job.id)).filter((id) => id !== input.ownCaseId)
    if (others.length) return { code: 'conflict', reason: `the job also serves ${others.join(', ')}` }
  }
  if (update.kind === 'link') {
    if ((await openCasesOf(tx, job.id)).includes(update.caseId)) return { code: 'conflict', reason: `the job serves ${update.caseId} already` }
    if (!(await caseFitsJob(tx, update.caseId, job.id))) return { code: 'not_found', reason: `${update.caseId} is not an open case in the place this job covers` }
    await linkJob(ctx, job.id, [update.caseId])
  }

  await writePatch(tx, job.id, result.patch)
  ctx.out.changedJob(job.id)
  if (job.kind === 'move' && result.patch.status && isClosed(result.patch.status)) await withdrawOffers(ctx, job.id, result.patch.status)
  const data = { update }
  await insertEvent(tx, { jobId: job.id, kind: result.line.kind, actor: input.actor, visibility: 'internal', summary: result.line.summary, data }, at)
  const cases = await openCasesOf(tx, job.id)
  for (const caseId of cases) {
    await insertEvent(tx, { caseId, kind: result.line.kind, actor: input.actor, visibility: 'internal', summary: `${job.id} ${job.title}: ${result.line.summary}`, data: { jobId: job.id, ...data } }, ctx.stamp())
    const refreshed = await refreshCase(ctx, caseId, { skipLocked: caseId !== input.ownCaseId })
    // The last open job closed: a workflow run waiting for the case's work moves on.
    if (refreshed && refreshed.after === 'waiting_on_guest' && refreshed.before !== 'waiting_on_guest') await resumeRunWaitingFor(ctx, caseId, 'job.changed', { kind: 'job_update', jobTitle: job.title, guestLine: null, allJobsDone: true })
  }

  const nowUrgent = update.kind === 'urgency' ? update.urgency === 'urgent' : job.urgency === 'urgent'
  if (nowUrgent && (update.kind === 'handTo' || update.kind === 'urgency')) {
    const team = update.kind === 'handTo' ? update.teamId : job.handedToId
    await queueUrgentJobAlert(tx, job.id, new Date(ctx.event.at), update.kind === 'handTo' ? `job:${job.id}:urgent_on_call:${team}` : undefined)
  }
  return null
}
