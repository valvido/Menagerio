// The agent's tools. The model proposes calls; each call's arguments are
// parsed here and checked against the rules before anything is written.
// Package 8 adds its door tools (unlock, backup key) through createCasework({ tools }).
import { z } from 'zod'
import { tool } from './tool.ts'
import { describeCallForTimeline, type Controls } from '../../../domain/agents/index.ts'
import { guestLineFor } from '../../../domain/building/index.ts'
import { decisionOptionsSchema, type JobDraft, type JobUpdate, type Refusal } from '../../../domain/events/index.ts'
import type { Limits, Outcome } from '../../../domain/workflows/index.ts'
import type { AgentContext, ToolCall, Trigger } from '../../agent/index.ts'
import type { Tx } from '../../postgres/index.ts'
import { AGENT, type Ctx } from './context.ts'
import { offerDecision as offerDecisionRule } from '../../../domain/jobs/index.ts'
import { createJob, linkJob, lockJob, openCasesOf, refreshCase, updateJob } from './jobs.ts'
import { gateFor, holdCall, recordCall } from './control.ts'
import { endRunningRun } from './run-store.ts'
import type { Stay, TeamRole } from './stay.ts'
import { teamFor } from './stay.ts'
import { insertCase, insertEvent, insertMessage, type CaseRow } from './store.ts'
import { resolveRecipient, sendEmail } from './email.ts'

/** One decision of the agent: what it knows, and the case it works on (opened on demand). */
export type AgentSession = {
  trigger: Trigger
  mode: 'reply' | 'draft'
  /**
   * The case was in Needs you when this decision began and no colleague took it yet:
   * the agent still talks to the guest, but leaves what a person now decides (opening doors) to them.
   */
  waitsForPerson: boolean
  stay: Stay | null
  kase: CaseRow | null
  /** The guest message that woke the agent; joins the case when the agent opens one. */
  guestMessageId: string | null
  /** Partner ids the agent was shown, the only ones it may dispatch to. */
  partnerIds: string[]
  /** The lock whose report woke the agent: a job it opens is marked with it, so the next report finds it. */
  lockId: string | null
  now: Date
  /** Set while a workflow run acts: its limits hold for every tool, whatever the model says. */
  run?: { id: string; limits: Limits }
  /** What Guest Communication lets the agent do right now (agent control), read in this transaction. */
  controls: Controls
  /**
   * How many calls of this decision were refused or only suggested so far,
   * and the latest such line: a call that ends up so did not act.
   */
  declined?: { count: number; last: string }
}

/** What a call that ran left to undo: the job it opened (cancelled on undo). */
export type Ran = { undo?: { jobId: string } }

/** How a tool did as a workflow step. */
export type StepResult = { outcome: Outcome; summary?: string; jobId?: string }

export type ToolCtx = Ctx & { session: AgentSession }

export type Tool<A = never> = {
  name: string
  description: string
  parameters: z.ZodType<A>
  /** While a colleague holds the conversation: run the call, or only suggest it on the timeline. */
  whileColleagueHolds: 'run' | 'suggest'
  /**
   * Optional work outside casework's transactions (e.g. a web search): runs
   * after the model decided and before the calls are applied, with nothing
   * locked, for the tool's first call in a decision only. What it answers, or
   * the error it threw, reaches `run` as `fetched`; later calls get none.
   */
  fetch?(args: A, context: AgentContext): Promise<unknown>
  /**
   * While a colleague holds the conversation and the tool only suggests: more
   * for the suggestion on the timeline than the call's arguments, e.g. the job
   * ready to open with one click (Live assist, package 15).
   */
  suggest?(ctx: ToolCtx, args: A): Promise<Record<string, unknown>>
  /** Runs the call. May answer what it left to undo (openJob: the job it opened). */
  run(ctx: ToolCtx, args: A, fetched?: Fetched): Promise<void | Ran>
  /**
   * The tool as a workflow step (open a job, unlock a door…): does only this,
   * with no follow-up of its own, and answers how it went. The workflow's
   * graph decides what comes next.
   */
  step?(ctx: ToolCtx, args: A): Promise<StepResult>
  /** The decision ends with this call: later calls are skipped (followWorkflow: the workflow's steps do the rest). */
  endsDecision?: boolean
}

/** What a tool's fetch answered before the apply transaction. */
export type Fetched = { ok: true; value: unknown } | { ok: false; error: string }

export { tool } from './tool.ts'

const text = z.string().trim().min(1).max(4000)
const urgency = z.enum(['urgent', 'high', 'medium', 'low'])
const caseId = z.string().regex(/^C-[0-9]+$/)

/** The case the agent works on, opened from the guest's message if it has none yet. */
export async function ensureCase(
  ctx: ToolCtx,
  input: { title?: string; guestTitle?: string; urgency?: z.infer<typeof urgency> } = {},
): Promise<CaseRow | null> {
  const { session } = ctx
  if (session.kase) {
    // A tool that needs the case more urgent than it is (a guest locked out) raises it, never lowers it.
    if (input.urgency) {
      await ctx.tx`update cases set urgency = ${input.urgency}::urgency where id = ${session.kase.id} and urgency > ${input.urgency}::urgency`
    }
    return session.kase
  }
  if (!session.stay || session.trigger.kind !== 'guest_message') return null
  const title = input.title ?? shorten(session.trigger.text)
  const id = await insertCase(
    ctx.tx,
    { reservationId: session.stay.reservationId, title, guestTitle: input.guestTitle ?? 'Your request', urgency: input.urgency ?? 'medium' },
    ctx.stamp(),
  )
  if (session.guestMessageId) await ctx.tx`update messages set case_id = ${id} where id = ${session.guestMessageId}`
  // Work the agent opened for this stay before the guest had a case (S02: the lock batteries, 18:30) joins it.
  const forThisStay = await ctx.tx<{ id: string }[]>`
    select j.id from jobs j
    where j.status not in ('done', 'cancelled') and not exists (select 1 from case_jobs cj where cj.job_id = j.id)
      and exists (select 1 from events e where e.job_id = j.id and e.kind = 'job_opened' and e.data ->> 'reservationId' = ${session.stay.reservationId})
    order by j.created_at`
  await insertEvent(ctx.tx, { caseId: id, kind: 'case_opened', actor: AGENT, visibility: 'guest', guestLine: 'We got your request.' }, ctx.stamp())
  await insertEvent(ctx.tx, { caseId: id, kind: 'case_opened', actor: AGENT, visibility: 'internal', summary: `Opened: ${title}` }, ctx.stamp())
  for (const job of forThisStay) await linkJob(ctx, job.id, [id])
  ctx.out.changedCase(id)
  session.kase = { id, reservation_resource_id: session.stay.reservationId, status: 'in_progress', taken_over_by_id: null, needs_you_reason: null, handover_note: null }
  return session.kase
}

/** A case title from the guest's first words. */
export function shorten(value: string, max = 80): string {
  const line = value.replace(/\s+/g, ' ').trim()
  return line.length <= max ? line : `${line.slice(0, max - 1).trimEnd()}…`
}

/** Records on the timeline what the agent wanted to do but did not, and why. */
export async function note(ctx: ToolCtx, kind: 'agent_suggested' | 'agent_tool_refused' | 'web_lookup', summary: string, data: Record<string, unknown>) {
  if (kind !== 'web_lookup') ctx.session.declined = { count: (ctx.session.declined?.count ?? 0) + 1, last: summary }
  const caseId = ctx.session.kase?.id
  if (!caseId) return
  await insertEvent(ctx.tx, { caseId, kind, actor: AGENT, visibility: 'internal', summary, data }, ctx.stamp())
}

/**
 * Writes the agent's draft for the colleague. One open draft per case: a
 * newer one replaces what the agent drafted before (the guest wrote again),
 * so the colleague sends an answer to the latest message.
 */
async function writeDraft(ctx: ToolCtx, kase: CaseRow, reservationId: string, body: string) {
  const replaced = await ctx.tx<{ id: string }[]>`
    update messages set draft_status = 'dismissed'
    where case_id = ${kase.id} and author_kind = 'agent' and draft_status = 'open' returning id::text`
  for (const old of replaced) {
    await insertEvent(ctx.tx, { caseId: kase.id, kind: 'draft_replaced', actor: AGENT, visibility: 'internal', summary: 'A newer agent draft replaced this one', data: { draftId: old.id } }, ctx.stamp())
  }
  const draftId = await insertMessage(
    ctx.tx,
    { reservationId, caseId: kase.id, author: AGENT, visibility: 'internal', body, draftStatus: 'open' },
    ctx.stamp(),
  )
  ctx.out.drafts.push({ caseId: kase.id, draftId, text: body })
  ctx.out.changedCase(kase.id)
}

const reply = tool({
  name: 'reply',
  description: 'Write to the guest. While a colleague holds the conversation this becomes a draft for them.',
  parameters: z.object({ text }),
  whileColleagueHolds: 'run',
  async run(ctx, { text: written }) {
    const { session } = ctx
    // A lock's or an outside company's report never reaches the guest straight away: prices and internal
    // details stay with colleagues, who can pass on what the guest needs. The building management's answer
    // to our emergency email (package 22) is the exception: the guests are told when it should work again.
    const buildingAnswer = session.trigger.kind === 'partner_report' ? session.trigger.buildingAnswer : undefined
    if (!session.stay || session.trigger.kind === 'device' || (session.trigger.kind === 'partner_report' && !buildingAnswer) || session.trigger.kind === 'job_timer') {
      return note(ctx, 'agent_suggested', `Agent suggests telling the guest: ${written}`, {})
    }
    // The building management's answer reaches the guest in our own words: the company's name, person and
    // note (free text from whoever holds the reply link) never reach the model's reply to the guest.
    const body = buildingAnswer ? guestLineFor(buildingAnswer) : written
    if (session.mode === 'draft' && session.kase) return writeDraft(ctx, session.kase, session.stay.reservationId, body)
    const channel = session.trigger.kind === 'guest_message' ? session.trigger.channel : 'chat'
    await insertMessage(
      ctx.tx,
      { reservationId: session.stay.reservationId, caseId: session.kase?.id ?? null, author: AGENT, channel, visibility: 'guest', body },
      ctx.stamp(),
    )
    ctx.out.replies.push({ reservationId: session.stay.reservationId, ...(session.kase ? { caseId: session.kase.id } : {}), text: body })
  },
})

/** openCase's arguments: casework checks a proposed openCase against them before it relies on it. */
export const openCaseArgs = z.object({ title: text.max(200), guestTitle: text.max(80), urgency })

const openCase = tool({
  name: 'openCase',
  description: 'Open a case for the guest\'s problem. title is for colleagues; guestTitle is how the guest sees it (e.g. "Heating"). If the guest already has an open case, it only raises its urgency.',
  parameters: openCaseArgs,
  whileColleagueHolds: 'run',
  async run(ctx, args) {
    await ensureCase(ctx, args)
  },
})

/** The case follows this active Playbook rule (counted once per case); refused on the timeline when there is no such rule. */
export async function followRuleOnCase(ctx: ToolCtx, kase: CaseRow, ruleId: string) {
  const [rule] = await ctx.tx<{ title: string }[]>`select title from rules where id = ${ruleId} and status = 'active'`
  if (!rule) return note(ctx, 'agent_tool_refused', 'No active rule with this id', { ruleId })
  const [current] = await ctx.tx<{ rule_id: string | null }[]>`select rule_id from cases where id = ${kase.id}`
  if (current.rule_id === ruleId) return
  await ctx.tx`update rules set times_used = times_used + 1 where id = ${ruleId}`
  await ctx.tx`update cases set rule_id = ${ruleId} where id = ${kase.id}`
  await insertEvent(ctx.tx, { caseId: kase.id, kind: 'rule_followed', actor: AGENT, visibility: 'internal', summary: `Following "${rule.title}"`, ruleId }, ctx.stamp())
  ctx.out.changedCase(kase.id)
}

const followRule = tool({
  name: 'followRule',
  description: 'Say which Playbook rule you follow for this case (its id from the context).',
  parameters: z.object({ ruleId: z.uuid() }),
  whileColleagueHolds: 'run',
  async run(ctx, { ruleId }) {
    const kase = await ensureCase(ctx)
    if (kase) await followRuleOnCase(ctx, kase, ruleId)
  },
})

const TEAM = z.enum(['property_management', 'cleaning_partner', 'guest_experience'])

const openJobArgs = z.object({
  kind: z.enum(['repair', 'check', 'cleaning', 'bring_item']),
  title: text.max(200),
  details: text.optional(),
  scope: z.enum(['reservation', 'unit', 'building']).describe('What the job covers: this stay, this unit, or the whole building'),
  team: TEAM,
  urgency,
  dispatchedToId: z.string().optional().describe('An outside company from partners, when one does the work'),
  decisionOptions: decisionOptionsSchema.optional().describe('Options for Property Management to choose from; the job waits for the decision'),
  alsoForCaseIds: z.array(caseId).max(20).optional().describe("Other guests' open cases in the same building this job also serves"),
  guestLine: text.max(200).optional().describe('What the guest reads on their request status, e.g. "We are booking a heating technician."'),
})

/** Other guests' open cases in the same building as the stay, among `ids`. */
async function casesInBuilding(tx: Tx, stay: Stay, ids: string[]) {
  if (!ids.length || !stay.buildingId) return []
  const rows = await tx<{ id: string }[]>`
    select c.id from cases c
    join reservations r on r.resource_id = c.reservation_resource_id
    join units u on u.resource_id = r.unit_resource_id
    join properties b on b.pms_id = u.parent_pms_id
    where c.id = any(${ids}) and c.status <> 'resolved' and b.resource_id = ${stay.buildingId}`
  return rows.map((r) => r.id)
}

type OpenJobArgs = z.infer<typeof openJobArgs>

/** The job an openJob call asks for, with the cases it serves: the agent's case and the other guests' cases in the building. */
async function jobFor(ctx: ToolCtx, args: OpenJobArgs, kase: CaseRow | null, stay: Stay): Promise<{ draft: JobDraft; caseIds: string[]; others: string[] }> {
  const { session } = ctx
  const others = await casesInBuilding(ctx.tx, stay, (args.alsoForCaseIds ?? []).filter((id) => id !== kase?.id))
  const caseIds = [...(kase ? [kase.id] : []), ...others]
  const scope = args.scope === 'building' && stay.buildingId ? 'multi_unit' : args.scope === 'reservation' ? 'reservation' : args.scope === 'building' ? 'unit' : args.scope
  const dispatchedToId = args.dispatchedToId && session.partnerIds.includes(args.dispatchedToId) ? args.dispatchedToId : undefined
  const draft: JobDraft = {
    kind: args.kind,
    title: args.title,
    details: args.details,
    target:
      scope === 'multi_unit'
        ? { scope, propertyId: stay.buildingId! }
        : scope === 'reservation'
          ? { scope, reservationId: stay.reservationId }
          : { scope: 'unit', unitId: stay.unitId },
    handedToId: await teamFor(ctx.tx, stay.city, args.team as TeamRole),
    urgency: args.urgency,
    dispatchedToId,
    decisionOptions: args.decisionOptions,
  }
  return { draft, caseIds, others }
}

/** Opens the job (or links the building's open one); answers its id and whether it is new, or null when there is no stay. */
async function openJobFor(ctx: ToolCtx, args: OpenJobArgs): Promise<{ id: string; created: boolean; shared?: boolean } | null> {
  const { session } = ctx
  const stay = session.stay
  if (!stay) return null
  const kase = session.trigger.kind === 'guest_message' ? await ensureCase(ctx) : session.kase
  const { draft, caseIds, others } = await jobFor(ctx, args, kase, stay)
  // The agent's guestLine is for its own guest only, on their own request.
  const guestLine = kase && args.guestLine ? { caseId: kase.id, text: args.guestLine } : undefined

  if (draft.target.scope === 'multi_unit') {
    // One open building job per kind, also when two guests report at the same moment.
    await ctx.tx`select pg_advisory_xact_lock(hashtext(${`building-job:${stay.buildingId}:${args.kind}`}))`
    const [open] = await ctx.tx<{ id: string }[]>`
      select id from jobs where scope = 'multi_unit' and property_resource_id = ${stay.buildingId} and kind = ${args.kind} and status not in ('done', 'cancelled')
      order by created_at limit 1`
    if (open) {
      await linkJob(ctx, open.id, caseIds)
      await insertEvent(ctx.tx, { jobId: open.id, kind: 'job_linked', actor: AGENT, visibility: 'internal', summary: `Linked ${caseIds.join(', ')}`, data: { caseIds } }, ctx.stamp())
      if (guestLine) await insertEvent(ctx.tx, { caseId: guestLine.caseId, jobId: open.id, kind: 'job_linked', actor: AGENT, visibility: 'guest', guestLine: guestLine.text }, ctx.stamp())
      for (const other of others) await refreshCase(ctx, other, { skipLocked: true })
      return { id: open.id, created: false }
    }
  }
  const jobId = await createJob(ctx, { draft, caseIds, actor: AGENT, guestLine, data: session.lockId ? { lockId: session.lockId } : undefined })
  await emailOutsideParty(ctx, stay, kase?.id ?? null, jobId, args)
  // Other guests' cases now have open work too. A case another event holds right now works its status out itself.
  for (const other of others) await refreshCase(ctx, other, { skipLocked: true })
  return { id: jobId, created: true, shared: others.length > 0 }
}

/**
 * Outside parties hear of a new job by email (package 31): the cleaning partner
 * when the job is theirs, the company it was dispatched to when there is one.
 * Arbio's own teams see it live on their board.
 */
async function emailOutsideParty(ctx: ToolCtx, stay: Stay, caseId: string | null, jobId: string, args: OpenJobArgs) {
  const to = args.dispatchedToId && ctx.session.partnerIds.includes(args.dispatchedToId) ? args.dispatchedToId : args.team === 'cleaning_partner' ? 'cleaning_partner' : null
  if (!to) return
  const recipient = await resolveRecipient(ctx.tx, stay, caseId, to)
  if ('refused' in recipient) return
  const lines = [
    `New job ${jobId} (${args.urgency}): ${args.title}`,
    args.details ?? null,
    `Apartment: ${stay.unitName}, ${stay.city}. Guest stays until ${stay.departureDate}.`,
    to === 'cleaning_partner' ? 'Please confirm when someone can come.' : 'Please reply with your earliest time and the price, including any surcharge.',
    'Arbio',
  ]
  await sendEmail(ctx, { to: recipient, subject: `Job ${jobId}: ${args.title}`, body: lines.filter(Boolean).join('\n'), caseId, jobId, by: AGENT })
}

const openJob = tool({
  name: 'openJob',
  description:
    'Open a job for the team that does the work. For a problem in several units of one building use scope "building"; an open building job of the same kind is linked instead of opening a second one.',
  parameters: openJobArgs,
  whileColleagueHolds: 'suggest',
  async suggest(ctx, args) {
    // The job as a colleague can open it (a job.opened event), for the case they hold.
    const stay = ctx.session.stay
    if (!stay) return {}
    const { draft, caseIds } = await jobFor(ctx, args, ctx.session.kase, stay)
    return { job: draft, caseIds }
  },
  async run(ctx, args) {
    const job = await openJobFor(ctx, args)
    // Only a job this call opened for this case alone can be undone: a job that also serves other guests' cases stays.
    return job?.created && !job.shared ? { undo: { jobId: job.id } } : undefined
  },
  async step(ctx, args) {
    const job = await openJobFor(ctx, args)
    return job ? { outcome: 'worked', jobId: job.id, summary: `Opened ${job.id}` } : { outcome: 'failed', summary: 'No stay to open a job for' }
  },
})

const offerDecision = tool({
  name: 'offerDecision',
  description:
    'An outside company offered times or prices for a job serving this case (e.g. "today 16:00 with surcharge, or Monday 08:00"): put the job up for Property Management to choose, one option per offer. Not for a job already decided or booked.',
  parameters: z.object({ jobId: z.string().regex(/^J-[0-9]+$/), options: decisionOptionsSchema }),
  whileColleagueHolds: 'run',
  async run(ctx, { jobId, options }) {
    const kase = ctx.session.kase
    if (!kase || !(await openCasesOf(ctx.tx, jobId)).includes(kase.id)) return note(ctx, 'agent_tool_refused', `${jobId} does not serve this case`, { call: 'offerDecision', jobId })
    const job = await lockJob(ctx.tx, jobId)
    if (!job) return note(ctx, 'agent_tool_refused', `No job ${jobId}`, { call: 'offerDecision', jobId })
    const result = offerDecisionRule(job, options)
    if (!result.ok) return note(ctx, 'agent_tool_refused', `Did not offer a decision on ${jobId}: ${result.refusal.reason}`, { call: 'offerDecision', jobId })
    const { status, waitingFor, decisionOptions } = result.patch
    await ctx.tx`
      update jobs set status = ${status}, waiting_for = ${waitingFor}, decision_options = ${ctx.tx.json(decisionOptions as never)}
      where id = ${jobId}`
    await insertEvent(ctx.tx, { jobId, kind: result.line.kind, actor: AGENT, visibility: 'internal', summary: result.line.summary, data: { options } }, ctx.stamp())
    ctx.out.changedJob(jobId)
    for (const caseId of await openCasesOf(ctx.tx, jobId)) await refreshCase(ctx, caseId, { skipLocked: caseId !== kase.id })
  },
})

const updateJobArgs = z.object({
  jobId: z.string().regex(/^J-[0-9]+$/),
  change: z
    .enum(['handTo', 'urgency', 'due', 'cancel', 'close', 'link'])
    .describe(
      'handTo: hand to another team (team). urgency: raise or lower it (urgency); the due time follows. due: move the due time (dueAt). ' +
        'cancel: the work is no longer needed (reason). close: you finished it yourself, e.g. the guest fixed it with your steps (report). ' +
        'link: the job also serves another case in the same place (caseId; leave it out to link a nearby job to this case).',
    ),
  team: TEAM.optional(),
  urgency: urgency.optional(),
  dueAt: z.iso.datetime({ offset: true }).optional().describe('ISO time with offset, e.g. 2026-11-28T16:00:00+01:00'),
  reason: text.max(500).optional().describe('Why, in a few words, for colleagues. Required to cancel.'),
  report: text.max(1000).optional().describe('What was done, for colleagues. Required to close.'),
  caseId: caseId.optional(),
})

/** The update the tool's flat arguments describe, or what is missing. */
async function updateFrom(ctx: ToolCtx, args: z.infer<typeof updateJobArgs>): Promise<JobUpdate | string> {
  const reason = args.reason ? { reason: args.reason } : {}
  switch (args.change) {
    case 'handTo':
      if (!args.team) return 'handTo needs a team'
      if (!ctx.session.stay) return 'no stay to find the team for'
      return { kind: 'handTo', teamId: await teamFor(ctx.tx, ctx.session.stay.city, args.team), ...reason }
    case 'urgency':
      return args.urgency ? { kind: 'urgency', urgency: args.urgency, ...reason } : 'urgency needs an urgency'
    case 'due':
      return args.dueAt ? { kind: 'due', dueAt: args.dueAt, ...reason } : 'due needs dueAt'
    case 'cancel':
      return args.reason ? { kind: 'cancel', reason: args.reason } : 'cancel needs a reason'
    case 'close':
      return args.report ? { kind: 'close', report: args.report } : 'close needs a report'
    case 'link': {
      const target = args.caseId ?? ctx.session.kase?.id
      return target ? { kind: 'link', caseId: target } : 'link needs a caseId'
    }
  }
}

/**
 * The agent updates a job (its updateJob tool, or a workflow step acting as
 * the agent). It may change only a job that serves the case it works on; a
 * link may also bring a nearby job to its own case. A refusal goes on the
 * case's timeline and is answered; null when the job was updated.
 */
export async function updateJobAsAgent(ctx: ToolCtx, jobId: string, update: JobUpdate): Promise<Refusal | null> {
  const kase = ctx.session.kase
  const serves = kase ? (await openCasesOf(ctx.tx, jobId)).includes(kase.id) : false
  const linksHere = update.kind === 'link' && kase !== null && update.caseId === kase.id
  const refusal: Refusal | null =
    serves || linksHere
      ? await updateJob(ctx, { jobId, update, actor: AGENT, ownCaseId: kase?.id ?? null })
      : { code: 'not_allowed', reason: `${jobId} does not serve this case` }
  if (refusal) await note(ctx, 'agent_tool_refused', `Did not update ${jobId} (${update.kind}): ${refusal.reason}`, { call: 'updateJob', jobId, update })
  return refusal
}

const updateJobTool = tool({
  name: 'updateJob',
  description:
    'Change a job that serves this case: hand it to another team, raise or lower its urgency, move its due time, cancel it with a reason, ' +
    'close one you finished yourself, or link it to another case in the same place. The team that now holds the job is told.',
  parameters: updateJobArgs,
  whileColleagueHolds: 'suggest',
  async run(ctx, args) {
    const update = await updateFrom(ctx, args)
    if (typeof update === 'string') return note(ctx, 'agent_tool_refused', `Refused updateJob: ${update}`, { call: 'updateJob', jobId: args.jobId })
    await updateJobAsAgent(ctx, args.jobId, update)
  },
})

const handToPerson = tool({
  name: 'handToPerson',
  description:
    'Hand the case to a person in Guest Communication (Needs you). note is the handover note: what you tried, what you opened, why you stop. draft is a first message the colleague can send.',
  parameters: z.object({ reason: z.enum(['guest_asked', 'agent_unsure', 'rule']), note: text, draft: text.optional() }),
  whileColleagueHolds: 'suggest',
  async run(ctx, { reason, note: handoverNote, draft }) {
    const kase = await ensureCase(ctx)
    if (!kase) return
    // Already waiting for a person: one handover, one note, one first draft, however often the guest asks.
    if (kase.status === 'needs_you') return
    await ctx.tx`
      update cases set status = 'needs_you', needs_you_reason = ${reason}, handover_note = ${handoverNote}, resolved_at = null
      where id = ${kase.id}`
    await insertEvent(ctx.tx, { caseId: kase.id, kind: 'needs_you', actor: AGENT, visibility: 'internal', summary: 'Handed to a person', why: handoverNote, data: { reason } }, ctx.stamp())
    // A person has the case now: a workflow it followed ends here (a run's own hand-over step ends its run itself).
    if (!ctx.session.run) await endRunningRun(ctx.tx, { caseId: kase.id, status: 'handed_to_person', why: 'the agent handed the case to a person' }, ctx.stamp)
    ctx.session.kase = { ...kase, status: 'needs_you', needs_you_reason: reason, handover_note: handoverNote }
    ctx.out.changedCase(kase.id)
    ctx.out.handedToPerson.push({ caseId: kase.id, reason })
    if (draft && ctx.session.stay) await writeDraft(ctx, ctx.session.kase, ctx.session.stay.reservationId, draft)
  },
})

const guestConfirmed = tool({
  name: 'guestConfirmed',
  description: 'The guest says the problem is fixed. The case is resolved once every job is done too.',
  parameters: z.object({}),
  whileColleagueHolds: 'run',
  async run(ctx) {
    const kase = ctx.session.kase
    if (!kase) return
    // Only the guest's own words confirm a fix, never a job update or a lock report.
    if (ctx.session.trigger.kind !== 'guest_message') {
      return note(ctx, 'agent_tool_refused', 'Only the guest confirms a fix', { call: 'guestConfirmed' })
    }
    await ctx.tx`update cases set guest_confirmed_at = ${ctx.stamp()} where id = ${kase.id}`
    await insertEvent(ctx.tx, { caseId: kase.id, kind: 'guest_confirmed', actor: AGENT, visibility: 'internal', summary: 'The guest confirmed the fix' }, ctx.stamp())
    ctx.out.changedCase(kase.id)
  },
})

const assistCall = tool({
  name: 'assistCall',
  description:
    'Only in mode "draft" while the guest talks to the colleague by voice (a call): what you notice, as short tags the colleague sees ' +
    '(e.g. "Heating failure", "Small child on site", "Repeat issue", "Frustrated"), and the number of the step of the Playbook rule the case is on now.',
  parameters: z.object({
    tags: z.array(z.string().trim().min(1).max(40)).max(6),
    step: z.number().int().min(1).max(30).optional().describe('The step of the rule this case follows, counted from 1'),
  }),
  whileColleagueHolds: 'run',
  async run(ctx, { tags, step }) {
    const kase = ctx.session.kase
    // For the colleague on the call only: while the agent talks to the guest there is nobody to assist.
    if (!kase || ctx.session.mode !== 'draft') return
    await insertEvent(
      ctx.tx,
      { caseId: kase.id, kind: 'copilot_noted', actor: AGENT, visibility: 'internal', summary: tags.length ? `Copilot noticed: ${tags.join(', ')}` : 'Copilot listened', data: { tags, ...(step ? { step } : {}) } },
      ctx.stamp(),
    )
    ctx.out.changedCase(kase.id)
  },
})

const resolveCase = tool({
  name: 'resolveCase',
  description:
    'The guest\'s problem is settled: the case is resolved as soon as every job serving it is done. guestLine is a last message to the guest.',
  parameters: z.object({ guestLine: text.max(500).optional() }),
  whileColleagueHolds: 'suggest',
  async run(ctx, { guestLine }) {
    if (!ctx.session.kase) return
    if (guestLine) await sayToGuest(ctx, guestLine)
    await requestDone(ctx, 'The agent resolved the case')
  },
})

// For tools added from outside casework (package 8's door tools): the agent's
// own ways to talk to the guest, hand to a person and open a job, so they stay
// the same whichever tool uses them.

/** Writes to the guest, or a draft for the colleague who holds the conversation. */
export const sayToGuest = (ctx: ToolCtx, text: string) => reply.run(ctx, { text } as never)

/** Hands the case to a person in Guest Communication (Needs you), with the handover note. */
export const handCaseToPerson = (ctx: ToolCtx, args: { reason: 'guest_asked' | 'agent_unsure' | 'rule' | 'agent_off'; note: string; draft?: string }) =>
  handToPerson.run(ctx, args as never)

/**
 * The guest asked for something and the agent did it at once (a booked late
 * check-out, added nights): there is no fix for the guest to confirm, so the
 * case resolves as soon as it has no open job. Only for a case that holds
 * nothing but that request.
 */
export async function requestDone(ctx: ToolCtx, summary: string) {
  const kase = ctx.session.kase
  if (!kase) return
  await ctx.tx`update cases set guest_confirmed_at = ${ctx.stamp()} where id = ${kase.id} and guest_confirmed_at is null`
  await insertEvent(ctx.tx, { caseId: kase.id, kind: 'request_done', actor: AGENT, visibility: 'internal', summary }, ctx.stamp())
  ctx.out.changedCase(kase.id)
}

/** Opens a job as the agent, for the cases given, and answers its id. */
export const openJobAsAgent = async (
  ctx: ToolCtx,
  input: {
    draft: JobDraft
    caseIds: string[]
    guestLine?: { caseId: string; text: string }
    tellGuest?: boolean
    data?: Record<string, unknown>
    alertOnCall?: boolean
  },
) => {
  const jobId = await createJob(ctx, { ...input, actor: AGENT })
  // The agent's own case is worked out when its decision ends; any other case now has open work too.
  // A case another event holds right now works its status out itself.
  for (const other of input.caseIds) if (other !== ctx.session.kase?.id) await refreshCase(ctx, other, { skipLocked: true })
  return jobId
}

/**
 * Runs the calls the model proposed, in order, each only after its arguments
 * parse: an unknown tool, a tool not in `tools` or bad arguments go on the
 * timeline as refused. Then agent control: a tool switched off or over its
 * limit per stay is refused, one set to ask first is held for a person
 * (agent_held_actions). While a colleague holds the conversation, tools that
 * change work are only suggested. Each call that ran is recorded on the
 * timeline (agent_called), with what it left to undo. `fetched[i]` is what
 * call i's tool fetched before the transaction (fetchFor).
 */
export async function runCalls(ctx: ToolCtx, calls: ToolCall[], tools: Tool[], fetched?: (Fetched | undefined)[]) {
  const colleagueHolds = Boolean(ctx.session.kase?.taken_over_by_id)
  for (const [i, call] of calls.entries()) {
    const tool = tools.find((t) => t.name === call.name)
    if (!tool) {
      await note(ctx, 'agent_tool_refused', `Unknown tool ${call.name}`, { call: call.name })
      continue
    }
    const args = tool.parameters.safeParse(call.args)
    if (!args.success) {
      await note(ctx, 'agent_tool_refused', `Refused ${call.name}: ${args.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`, { call: call.name })
      continue
    }
    const gate = await gateFor(ctx, tool.name)
    if (gate.do === 'refuse') {
      await note(ctx, 'agent_tool_refused', `Refused ${call.name}: ${gate.why}`, { call: call.name, args: args.data as Record<string, unknown> })
      continue
    }
    if (colleagueHolds && tool.whileColleagueHolds === 'suggest') {
      const more = tool.suggest ? await tool.suggest(ctx, args.data as never) : {}
      await note(ctx, 'agent_suggested', `Agent suggests: ${call.name}`, { call: call.name, args: args.data as Record<string, unknown>, ...more })
      continue
    }
    if (gate.do === 'hold') {
      // A call is held on its case; without one (a lock report) there is nobody to show it to.
      if (!(await holdCall(ctx, tool.name, args.data as Record<string, unknown>, gate.why))) {
        await note(ctx, 'agent_tool_refused', `Refused ${call.name}: ${gate.why}, and there is no case to hold it on`, { call: call.name })
      }
      continue
    }
    await runAndRecord(ctx, tool, args.data, fetched?.[i])
    if (tool.endsDecision) return
  }
}

/**
 * Runs one checked call and records it on the timeline (agent_called), unless
 * the tool refused it or only suggested it itself. Answers whether it acted,
 * or the line the tool refused it with.
 */
export async function runAndRecord(ctx: ToolCtx, tool: Tool, args: unknown, fetched?: Fetched, more: Record<string, unknown> = {}): Promise<{ acted: true } | { acted: false; why: string }> {
  const before = ctx.session.declined?.count ?? 0
  const ran = await tool.run(ctx, args as never, fetched)
  const declined = ctx.session.declined
  if (declined && declined.count > before) return { acted: false, why: declined.last }
  await recordCall(ctx, tool.name, describeCallForTimeline(tool.name, args), { call: tool.name, args, ...(ran?.undo ? { undo: ran.undo } : {}), ...more })
  return { acted: true }
}

/** The agent's own tools. Door tools come from package 8, followWorkflow from the workflow runtime. */
export const CORE_TOOLS: Tool[] = [reply, openCase, followRule, openJob, offerDecision, updateJobTool, handToPerson, guestConfirmed, resolveCase, assistCall]
