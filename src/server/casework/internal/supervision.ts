// Guest Communication supervising the agent (Agent control): the events that
// pause, stop, tell, switch and approve, and what happens to a wake while the
// agent is off. Only Guest Communication controls the agent, as only it talks
// to guests.
import { ACTION_EVENTS, ALWAYS_ON, lastUndoable, whySwitchedOff } from '../../../domain/agents/index.ts'
import { LEVELS } from '../../../domain/workflows/index.ts'
import type { Trigger } from '../../agent/index.ts'
import { actorRow, AGENT, type Ctx, type EventOf } from './context.ts'
import { dismissHeld, gateFor, loadControls, mayAsk, type HeldWake } from './control.ts'
import { colleagueOf, mustTalkToGuests } from './conversation.ts'
import { refreshCase, updateJob } from './jobs.ts'
import { refuse } from './outcome.ts'
import { endRunningRun } from './run-store.ts'
import { loadStay } from './stay.ts'
import { firstName, insertEvent, insertMessage, lockCase, type CaseRow } from './store.ts'
import { ensureCase, handCaseToPerson, runAndRecord, sayToGuest, type AgentSession, type ToolCtx } from './tools.ts'

/** What the guest reads when the agent stops and a person takes over. */
export const TAKEOVER_LINE = 'Thank you. A colleague from our guest team takes over now and will answer you here.'

const whatHappened = (trigger: Trigger): string => {
  switch (trigger.kind) {
    case 'guest_message':
      return "the guest's message"
    case 'job_update':
      return `the update on "${trigger.jobTitle}"`
    case 'device':
      return `${trigger.lockName} reporting ${trigger.report.replace('_', ' ')}`
    case 'partner_report':
      return `${trigger.from}'s ${trigger.channel}`
    case 'job_timer':
      return `"${trigger.jobTitle}" (${trigger.reason === 'overdue' ? 'overdue' : 'not taken'})`
    case 'workflow_timer':
      return `the workflow step "${trigger.stepTitle}"`
    case 'colleague_instruction':
      return "a colleague's instruction"
  }
}

/**
 * The agent is off for this wake (paused on the case, all off, or this agent
 * off): no model was called. The guest is never left in silence: the case
 * goes to a person (Needs you) with a note, and a guest who wrote is told a
 * colleague takes over. A case a person has already needs nothing more. A
 * colleague's instruction stays on the timeline for the agent's next decision.
 */
export async function whenOff(ctx: ToolCtx, why: string) {
  const { session } = ctx
  const trigger = session.trigger
  if (trigger.kind === 'colleague_instruction') return
  const kase = session.kase ?? (trigger.kind === 'guest_message' ? await ensureCase(ctx) : null)
  if (!kase) return
  const what = whatHappened(trigger)
  await insertEvent(ctx.tx, { caseId: kase.id, kind: ACTION_EVENTS.heldBack, actor: AGENT, visibility: 'internal', summary: `${why}: the agent did not act on ${what}` }, ctx.stamp())
  ctx.out.changedCase(kase.id)
  if (kase.taken_over_by_id || kase.status === 'needs_you') return
  if (trigger.kind === 'guest_message') await sayToGuest(ctx, TAKEOVER_LINE)
  await handCaseToPerson(ctx, { reason: 'agent_off', note: `${why}, so the agent did not act on ${what}. Please take the case from here.` })
}

/** The case an event names, locked; refused when it does not exist or is resolved. Only Guest Communication. */
async function caseFor(ctx: Ctx, caseId: string): Promise<CaseRow> {
  await mustTalkToGuests(ctx)
  const kase = await lockCase(ctx.tx, caseId, ctx.stamp)
  if (!kase) return refuse('not_found', `no case ${caseId}`)
  if (kase.status === 'resolved') return refuse('conflict', 'the case is resolved')
  ctx.out.changedCase(kase.id)
  return kase
}

const nameOf = async (ctx: Ctx) => (await firstName(ctx.tx, colleagueOf(ctx).personId)) ?? 'A colleague'

/** A line on the case's timeline, by the colleague who sent the event. */
async function line(ctx: Ctx, caseId: string, kind: string, summary: string, data: Record<string, unknown> = {}, at = ctx.stamp()) {
  await insertEvent(ctx.tx, { caseId, kind, actor: actorRow(ctx.event.actor), visibility: 'internal', summary, data }, at)
}

export async function agentPaused(ctx: Ctx<EventOf<'agent.paused'>>) {
  const kase = await caseFor(ctx, ctx.event.caseId)
  const at = ctx.stamp()
  const paused = await ctx.tx`
    update cases set agent_paused_at = ${at}, agent_paused_by_id = ${colleagueOf(ctx).personId}
    where id = ${kase.id} and agent_paused_at is null returning id`
  if (!paused.length) refuse('conflict', 'the agent is already paused on this case')
  await line(ctx, kase.id, 'agent_paused', `${await nameOf(ctx)} paused the agent`, {}, at)
}

export async function agentResumed(ctx: Ctx<EventOf<'agent.resumed'>>) {
  const kase = await caseFor(ctx, ctx.event.caseId)
  const resumed = await ctx.tx`
    update cases set agent_paused_at = null, agent_paused_by_id = null
    where id = ${kase.id} and agent_paused_at is not null returning id`
  if (!resumed.length) refuse('conflict', 'the agent is not paused on this case')
  await line(ctx, kase.id, 'agent_resumed', `${await nameOf(ctx)} let the agent work again`)
}

/**
 * Stop all: every agent off, and every case the agent holds (no colleague
 * took it) goes to people: what it held for approval is dismissed, a case not
 * yet in Needs you is put there with a handover note, its workflow stops and
 * its guest is told a colleague takes over. Turned back on with the switches.
 * A case another event is handling at this moment hands itself over (see below).
 */
export async function agentStoppedAll(ctx: Ctx<EventOf<'agent.stoppedAll'>>) {
  await mustTalkToGuests(ctx)
  const me = colleagueOf(ctx)
  const name = await nameOf(ctx)
  await ctx.tx`update agent_switches set is_on = false, changed_by_id = ${me.personId}, changed_at = ${ctx.stamp()} where agent = 'all'`
  // A case another event holds right now is skipped, so Stop all never waits on (or deadlocks with) one case's
  // work: that event's agent reads the switch again before it acts, finds every agent off and hands the case over.
  const live = await ctx.tx<CaseRow[]>`
    select id, reservation_resource_id, status, taken_over_by_id, needs_you_reason, handover_note from cases
    where status <> 'resolved' and taken_over_by_id is null order by id for no key update skip locked`
  for (const kase of live) {
    await dismissHeld(ctx.tx, kase.id, me.personId, ctx.stamp())
    await line(ctx, kase.id, 'agent_stopped', `${name} stopped all agents`)
    ctx.out.changedCase(kase.id)
    if (kase.status === 'needs_you') continue
    const note = `${name} stopped all agents. The agent does nothing more here: read the conversation and take the case from here.`
    await ctx.tx`update cases set status = 'needs_you', needs_you_reason = 'agent_off', handover_note = ${note}, resolved_at = null where id = ${kase.id}`
    await line(ctx, kase.id, 'needs_you', 'Handed to a person: all agents stopped', { reason: 'agent_off' })
    await endRunningRun(ctx.tx, { caseId: kase.id, status: 'stopped', why: `${name} stopped all agents` }, ctx.stamp)
    // A contact who could not sign in has no reservation and no chat to tell.
    if (kase.reservation_resource_id) {
      await insertMessage(ctx.tx, { reservationId: kase.reservation_resource_id, caseId: kase.id, author: AGENT, visibility: 'guest', body: TAKEOVER_LINE }, ctx.stamp())
      ctx.out.replies.push({ reservationId: kase.reservation_resource_id, caseId: kase.id, text: TAKEOVER_LINE })
    }
    ctx.out.handedToPerson.push({ caseId: kase.id, reason: 'agent_off' })
  }
}

/**
 * A colleague tells the agent what to do on a case, maybe instead of an
 * action it holds (dismissed then). The instruction goes in the agent's
 * context from now on, and the agent decides on it at once (unless it is off).
 */
export async function agentTold(ctx: Ctx<EventOf<'agent.told'>>) {
  const { event } = ctx
  const kase = await caseFor(ctx, event.caseId)
  const at = ctx.stamp()
  if (event.insteadOf) {
    const [held] = await ctx.tx<{ case_id: string; status: string }[]>`select case_id, status from agent_held_actions where id = ${event.insteadOf} for update`
    if (!held || held.case_id !== kase.id) refuse('not_found', `no held action ${event.insteadOf} on ${kase.id}`)
    if (held.status !== 'held') refuse('conflict', `the action was already ${held.status}`)
    await dismissHeld(ctx.tx, kase.id, colleagueOf(ctx).personId, at, event.insteadOf)
  }
  await line(ctx, kase.id, 'agent_told', `${await nameOf(ctx)} told the agent: ${event.text}`, { text: event.text, ...(event.insteadOf ? { insteadOf: event.insteadOf } : {}) }, at)
  ctx.wakes.push({ trigger: { kind: 'colleague_instruction', text: event.text }, reservationId: kase.reservation_resource_id, caseId: kase.id })
}

export async function agentLevelSet(ctx: Ctx<EventOf<'agent.levelSet'>>) {
  const kase = await caseFor(ctx, ctx.event.caseId)
  await ctx.tx`update cases set agent_level = ${ctx.event.level}::agent_level where id = ${kase.id}`
  await line(ctx, kase.id, 'agent_level_set', `${await nameOf(ctx)} set the agent to ${LEVELS[ctx.event.level].label}`, { level: ctx.event.level })
}

export async function agentSwitched(ctx: Ctx<EventOf<'agent.switched'>>) {
  await mustTalkToGuests(ctx)
  await ctx.tx`
    update agent_switches set is_on = ${ctx.event.on}, changed_by_id = ${colleagueOf(ctx).personId}, changed_at = ${ctx.stamp()}
    where agent = ${ctx.event.agent}`
}

export async function toolSet(ctx: Ctx<EventOf<'tool.set'>>) {
  const { event } = ctx
  await mustTalkToGuests(ctx)
  const tool = ctx.agent.tools.find((t) => t.name === event.tool)
  if (!tool) return refuse('not_found', `no tool ${event.tool}`)
  if (event.mode === 'ask' && !mayAsk(tool)) refuse('conflict', `${tool.name} cannot wait for a person`)
  if (ALWAYS_ON[tool.name] && (event.mode === 'off' || event.maxPerStay !== null)) refuse('conflict', `${tool.name} always stays on: a guest is never left without an answer`)
  await ctx.tx`
    insert into agent_tools (tool, mode, max_per_stay, changed_by_id, changed_at)
    values (${tool.name}, ${event.mode}::agent_tool_mode, ${event.maxPerStay}, ${colleagueOf(ctx).personId}, ${ctx.stamp()})
    on conflict (tool) do update set mode = excluded.mode, max_per_stay = excluded.max_per_stay,
      changed_by_id = excluded.changed_by_id, changed_at = excluded.changed_at`
}

/**
 * A colleague approves an action the agent held, maybe with changed
 * arguments: it runs now, as the agent would have run it, on the case as it is
 * now. A person decided, so a tool that leaves things to a person while the
 * case waits for one (doors) runs too. Refused when the tool is now switched
 * off or over its limit, or when the tool itself refuses.
 */
export async function actionApproved(ctx: Ctx<EventOf<'action.approved'>>) {
  const { event } = ctx
  await mustTalkToGuests(ctx)
  // The case first, then the held row: the same order as Stop all and an instruction instead, so they never deadlock.
  const [where] = await ctx.tx<{ case_id: string }[]>`select case_id from agent_held_actions where id = ${event.actionId}`
  if (!where) return refuse('not_found', `no held action ${event.actionId}`)
  const kase = await caseFor(ctx, where.case_id)
  const [held] = await ctx.tx<{ id: string; case_id: string; tool: string; args: unknown; wake: HeldWake; status: string }[]>`
    select id::text, case_id, tool, args, wake, status::text from agent_held_actions where id = ${event.actionId} for update`
  if (held.status !== 'held') refuse('conflict', `the action was already ${held.status}`)
  const tool = ctx.agent.tools.find((t) => t.name === held.tool)
  if (!tool) return refuse('not_found', `no tool ${held.tool}`)
  const args = tool.parameters.safeParse(event.args ?? held.args)
  if (!args.success) return refuse('conflict', `the arguments do not fit ${tool.name}: ${args.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`)

  const session: AgentSession = {
    trigger: held.wake.trigger,
    mode: kase.taken_over_by_id ? 'draft' : 'reply',
    waitsForPerson: false,
    stay: kase.reservation_resource_id ? await loadStay(ctx.tx, kase.reservation_resource_id) : null,
    kase,
    guestMessageId: held.wake.guestMessageId,
    partnerIds: held.wake.partnerIds,
    lockId: held.wake.lockId,
    now: new Date(event.at),
    controls: await loadControls(ctx.tx, kase.id, { beforeActing: true }),
  }
  const toolCtx: ToolCtx = { ...ctx, session }
  const off = whySwitchedOff(session.controls, tool.name)
  if (off) refuse('conflict', off)
  const gate = await gateFor(toolCtx, tool.name)
  if (gate.do === 'refuse') refuse('conflict', gate.why)
  const me = colleagueOf(ctx).personId
  const ran = await runAndRecord(toolCtx, tool, args.data, undefined, { heldId: held.id, approvedBy: me })
  if (!ran.acted) refuse('conflict', ran.why)
  await ctx.tx`
    update agent_held_actions set status = 'approved', args = ${ctx.tx.json(args.data as never)}, decided_by_id = ${me}, decided_at = ${ctx.stamp()}
    where id = ${held.id}`
  if (session.kase) await refreshCase(ctx, session.kase.id)
}

/**
 * A colleague undoes the agent's newest action on the case that can truly be
 * reversed: a job it opened, still open, is cancelled. Sent messages cannot
 * be unsent, so there is nothing else to undo.
 */
export async function actionUndone(ctx: Ctx<EventOf<'action.undone'>>) {
  const kase = await caseFor(ctx, ctx.event.caseId)
  const events = await ctx.tx<{ id: string; case_id: string; kind: string; summary: string; data: unknown; occurred_at: Date }[]>`
    select id::text, case_id, kind, summary, data, occurred_at from events
    where case_id = ${kase.id} and kind in (${ACTION_EVENTS.called}, ${ACTION_EVENTS.undone})`
  const jobIds = events.map((e) => (e.data as { undo?: { jobId?: string } }).undo?.jobId).filter((id): id is string => typeof id === 'string')
  const open = jobIds.length
    ? await ctx.tx<{ id: string }[]>`select id from jobs where id = any(${jobIds}) and status not in ('done', 'cancelled')`
    : []
  const target = lastUndoable(
    events.map((e) => ({ ...e, occurred_at: new Date(e.occurred_at).toISOString() })),
    new Set(open.map((j) => j.id)),
  )
  if (!target) return refuse('conflict', 'nothing the agent did on this case can be undone')
  const name = await nameOf(ctx)
  const refusal = await updateJob(ctx, { jobId: target.jobId, update: { kind: 'cancel', reason: `${name} undid the agent's action` }, actor: actorRow(ctx.event.actor), ownCaseId: kase.id, by: 'colleague' })
  if (refusal) refuse(refusal.code, refusal.reason)
  await line(ctx, kase.id, ACTION_EVENTS.undone, `${name} undid: ${target.summary}`, { eventId: target.eventId, jobId: target.jobId })
  ctx.out.changedJob(target.jobId)
  await refreshCase(ctx, kase.id)
}
