// The agent's tools. The model proposes calls; each call's arguments are
// parsed here and checked against the rules before anything is written.
// Package 8 adds its door tools (unlock, backup key) through createCasework({ tools }).
import { z } from 'zod'
import { decisionOptionsSchema, type JobDraft } from '../../../domain/events/index.ts'
import type { AgentContext, Trigger } from '../../agent/index.ts'
import type { Tx } from '../../postgres/index.ts'
import { AGENT, type Ctx } from './context.ts'
import { offerDecision as offerDecisionRule } from '../../../domain/jobs/index.ts'
import { createJob, linkJob, lockJob, openCasesOf, refreshCase } from './jobs.ts'
import type { Stay, TeamRole } from './stay.ts'
import { teamFor } from './stay.ts'
import { insertCase, insertEvent, insertMessage, type CaseRow } from './store.ts'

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
}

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
  run(ctx: ToolCtx, args: A, fetched?: Fetched): Promise<void>
}

/** What a tool's fetch answered before the apply transaction. */
export type Fetched = { ok: true; value: unknown } | { ok: false; error: string }

/** A tool, with its argument type checked against its parameters. */
export const tool = <A>(t: Tool<A>): Tool => t as unknown as Tool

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
    where j.status <> 'done' and not exists (select 1 from case_jobs cj where cj.job_id = j.id)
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
  const caseId = ctx.session.kase?.id
  if (!caseId) return
  await insertEvent(ctx.tx, { caseId, kind, actor: AGENT, visibility: 'internal', summary, data }, ctx.stamp())
}

/**
 * Writes the agent's draft for the colleague. One open draft per case: a
 * newer one replaces what the agent drafted before (the guest wrote again),
 * so the colleague sends an answer to the latest message.
 */
async function writeDraft(ctx: ToolCtx, kase: CaseRow, body: string) {
  const replaced = await ctx.tx<{ id: string }[]>`
    update messages set draft_status = 'dismissed'
    where case_id = ${kase.id} and author_kind = 'agent' and draft_status = 'open' returning id::text`
  for (const old of replaced) {
    await insertEvent(ctx.tx, { caseId: kase.id, kind: 'draft_replaced', actor: AGENT, visibility: 'internal', summary: 'A newer agent draft replaced this one', data: { draftId: old.id } }, ctx.stamp())
  }
  const draftId = await insertMessage(
    ctx.tx,
    { reservationId: kase.reservation_resource_id, caseId: kase.id, author: AGENT, visibility: 'internal', body, draftStatus: 'open' },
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
  async run(ctx, { text: body }) {
    const { session } = ctx
    // A lock's or an outside company's report never reaches the guest straight away: prices and internal
    // details stay with colleagues, who can pass on what the guest needs.
    if (!session.stay || session.trigger.kind === 'device' || session.trigger.kind === 'partner_report') {
      return note(ctx, 'agent_suggested', `Agent suggests telling the guest: ${body}`, {})
    }
    if (session.mode === 'draft' && session.kase) return writeDraft(ctx, session.kase, body)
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

const followRule = tool({
  name: 'followRule',
  description: 'Say which Playbook rule you follow for this case (its id from the context).',
  parameters: z.object({ ruleId: z.uuid() }),
  whileColleagueHolds: 'run',
  async run(ctx, { ruleId }) {
    const kase = await ensureCase(ctx)
    if (!kase) return
    const [rule] = await ctx.tx<{ title: string }[]>`select title from rules where id = ${ruleId} and status = 'active'`
    if (!rule) return note(ctx, 'agent_tool_refused', 'No active rule with this id', { ruleId })
    const [current] = await ctx.tx<{ rule_id: string | null }[]>`select rule_id from cases where id = ${kase.id}`
    if (current.rule_id === ruleId) return
    await ctx.tx`update rules set times_used = times_used + 1 where id = ${ruleId}`
    await ctx.tx`update cases set rule_id = ${ruleId} where id = ${kase.id}`
    await insertEvent(ctx.tx, { caseId: kase.id, kind: 'rule_followed', actor: AGENT, visibility: 'internal', summary: `Following "${rule.title}"`, ruleId }, ctx.stamp())
    ctx.out.changedCase(kase.id)
  },
})

const openJobArgs = z.object({
  kind: z.enum(['repair', 'check', 'cleaning', 'bring_item']),
  title: text.max(200),
  details: text.optional(),
  scope: z.enum(['reservation', 'unit', 'building']).describe('What the job covers: this stay, this unit, or the whole building'),
  team: z.enum(['property_management', 'cleaning_partner', 'guest_experience']),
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

const openJob = tool({
  name: 'openJob',
  description:
    'Open a job for the team that does the work. For a problem in several units of one building use scope "building"; an open building job of the same kind is linked instead of opening a second one.',
  parameters: openJobArgs,
  whileColleagueHolds: 'suggest',
  async run(ctx, args) {
    const { session } = ctx
    const stay = session.stay
    if (!stay) return
    const kase = session.trigger.kind === 'guest_message' ? await ensureCase(ctx) : session.kase
    const others = await casesInBuilding(ctx.tx, stay, (args.alsoForCaseIds ?? []).filter((id) => id !== kase?.id))
    const caseIds = [...(kase ? [kase.id] : []), ...others]
    const scope = args.scope === 'building' && stay.buildingId ? 'multi_unit' : args.scope === 'reservation' ? 'reservation' : args.scope === 'building' ? 'unit' : args.scope
    // The agent's guestLine is for its own guest only, on their own request.
    const guestLine = kase && args.guestLine ? { caseId: kase.id, text: args.guestLine } : undefined

    if (scope === 'multi_unit') {
      // One open building job per kind, also when two guests report at the same moment.
      await ctx.tx`select pg_advisory_xact_lock(hashtext(${`building-job:${stay.buildingId}:${args.kind}`}))`
      const [open] = await ctx.tx<{ id: string }[]>`
        select id from jobs where scope = 'multi_unit' and property_resource_id = ${stay.buildingId} and kind = ${args.kind} and status <> 'done'
        order by created_at limit 1`
      if (open) {
        await linkJob(ctx, open.id, caseIds)
        await insertEvent(ctx.tx, { jobId: open.id, kind: 'job_linked', actor: AGENT, visibility: 'internal', summary: `Linked ${caseIds.join(', ')}`, data: { caseIds } }, ctx.stamp())
        if (guestLine) await insertEvent(ctx.tx, { caseId: guestLine.caseId, jobId: open.id, kind: 'job_linked', actor: AGENT, visibility: 'guest', guestLine: guestLine.text }, ctx.stamp())
        for (const other of others) await refreshCase(ctx, other, { skipLocked: true })
        return
      }
    }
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
    await createJob(ctx, { draft, caseIds, actor: AGENT, guestLine, data: session.lockId ? { lockId: session.lockId } : undefined })
    // Other guests' cases now have open work too. A case another event holds right now works its status out itself.
    for (const other of others) await refreshCase(ctx, other, { skipLocked: true })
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
    ctx.session.kase = { ...kase, status: 'needs_you', needs_you_reason: reason, handover_note: handoverNote }
    ctx.out.changedCase(kase.id)
    ctx.out.handedToPerson.push({ caseId: kase.id, reason })
    if (draft) await writeDraft(ctx, ctx.session.kase, draft)
  },
})

const proposeRule = tool({
  name: 'proposeRule',
  description: 'When no Playbook rule fits, propose a rule for next time. Guest Communication approves it before it is used.',
  parameters: z.object({
    category: z.enum(['access', 'building', 'cleaning', 'compensation', 'move', 'repair', 'stay']),
    title: text.max(200),
    appliesWhen: text,
    agentDoes: text,
    tellGuest: text.optional(),
    handToPerson: text.optional(),
  }),
  whileColleagueHolds: 'run',
  async run(ctx, rule) {
    // At most one proposal per case: a chatty guest cannot fill Guest Communication's approval list.
    if (ctx.session.kase) {
      const [already] = await ctx.tx`select 1 from events where case_id = ${ctx.session.kase.id} and kind = 'rule_proposed' limit 1`
      if (already) return note(ctx, 'agent_tool_refused', 'A rule was already proposed for this case', { call: 'proposeRule' })
    }
    const [row] = await ctx.tx<{ id: string }[]>`
      insert into rules (category, title, applies_when, agent_does, tell_guest, hand_to_person, status, source)
      values (${rule.category}, ${rule.title}, ${rule.appliesWhen}, ${rule.agentDoes}, ${rule.tellGuest ?? null}, ${rule.handToPerson ?? null},
              'waiting_for_approval', 'learned')
      returning id::text`
    const kase = await ensureCase(ctx)
    if (kase) {
      await insertEvent(ctx.tx, { caseId: kase.id, kind: 'rule_proposed', actor: AGENT, visibility: 'internal', summary: `Proposed a rule: ${rule.title}`, data: { ruleId: row.id } }, ctx.stamp())
    }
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

// For tools added from outside casework (package 8's door tools): the agent's
// own ways to talk to the guest, hand to a person and open a job, so they stay
// the same whichever tool uses them.

/** Writes to the guest, or a draft for the colleague who holds the conversation. */
export const sayToGuest = (ctx: ToolCtx, text: string) => reply.run(ctx, { text } as never)

/** Hands the case to a person in Guest Communication (Needs you), with the handover note. */
export const handCaseToPerson = (ctx: ToolCtx, args: { reason: 'guest_asked' | 'agent_unsure' | 'rule'; note: string; draft?: string }) =>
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

/** The agent's own tools. Door tools come from package 8. */
export const CORE_TOOLS: Tool[] = [reply, openCase, followRule, openJob, offerDecision, handToPerson, proposeRule, guestConfirmed]
