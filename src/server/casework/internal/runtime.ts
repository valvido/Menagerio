// The workflow runtime: a case that follows a workflow moves through its
// steps here. Casework holds the current step on the case's run.
//
//   - Steps that need no judgement (open or update a job, notify on call,
//     unlock a door, give the key box code, check a lock, tell the guest,
//     resolve, hand to a person) run in code, through the same tools the
//     agent uses, inside the event's transaction.
//   - Steps that need judgement (ask the guest, branch, agent decides) and
//     waits for a guest's answer that must "count" go to the model at the
//     step's level, with only that step's tools: the run parks on the step and
//     asks for the agent (a wake with `run`), and the decision comes back here.
//   - Waits park the run until the event they wait for, or until
//     waiting_until, when the timers send time.passed for the case.
//
// Each finished step is recorded on the run and on the case's timeline, and
// the run moves on with `next` from src/domain/workflows. The workflow's
// limits hold in code: unlocks per stay (the door tools read session.run),
// and a person takes over once the run is older than handToPersonAfterMinutes.
import { z } from 'zod'
import type { JobUpdate } from '../../../domain/events/index.ts'
import { describeCallForTimeline } from '../../../domain/agents/index.ts'
import { STEP_TYPES, levelFor, modelStepGivenUpAt, next, outcomeLabel, toolsFor, type AgentLevel, type Outcome, type Step } from '../../../domain/workflows/index.ts'
import type { AgentContext, ToolCall } from '../../agent/index.ts'
import type { Tx } from '../../postgres/index.ts'
import type { AgentWake } from './agent.ts'
import { AGENT } from './context.ts'
import { appendStep, endRun, endRunningRun, everRan, insertRun, liveWorkflows, park, runningRun, stepOf, waitingOf, workDone, type LoadedRun } from './run-store.ts'

export { runWaitingFor, waitingOf, type Waiting } from './run-store.ts'
import { teamFor, type TeamRole } from './stay.ts'
import { insertEvent, type CaseRow } from './store.ts'
import { gateFor, recordCall } from './control.ts'
import { ensureCase, followRuleOnCase, handCaseToPerson, note, requestDone, runCalls, sayToGuest, tool, updateJobAsAgent, type Fetched, type StepResult, type Tool, type ToolCtx } from './tools.ts'

/** A run moves through at most this many steps per event: a loop in a workflow hands the case to a person. */
const MAX_STEPS_PER_EVENT = 30

const minutesFrom = (at: Date, minutes: number) => new Date(at.getTime() + minutes * 60_000)

const isNight = (at: Date) => {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', hour12: false }).format(at))
  return hour >= 23 || hour < 7
}

/**
 * Whether the run's time is up at `at`: past its hand-over limit ('deadline'),
 * or past its step's waiting_until (a wait for a time ends worked, any other
 * wait timed out), or parked on a step the model works whose decision never
 * came back (timed out). Null when nothing is due.
 */
export function dueOutcome(run: LoadedRun, at: Date): Outcome | 'deadline' | null {
  if (at >= minutesFrom(run.started_at, run.workflow.limits.handToPersonAfterMinutes)) return 'deadline'
  if (!run.waiting_until) {
    // Only a step the model works parks with no waiting_until.
    const given = run.current_step_id && at >= modelStepGivenUpAt(run.updated_at, run.workflow.timeBudgetSeconds)
    return given ? 'timed_out' : null
  }
  if (at < run.waiting_until) return null
  const waiting = waitingOf(run)
  // A wait for a time, or for the timer, is over when the time is: that is the step working.
  return waiting?.for === 'time' || waiting?.for === 'time.passed' ? 'worked' : 'timed_out'
}

// ---- Starting a run --------------------------------------------------------------

/** Which live workflows new cases may follow: all, none, or only one (Try it). */
export type WorkflowChoice = 'live' | 'off' | { only: string }

/**
 * The live workflows a guest's new case may follow, for the agent to choose
 * from. Empty when the case followed one already, or a person has it (a
 * colleague holds the conversation, or it waits in Needs you).
 */
export async function candidatesFor(tx: Tx, kase: CaseRow | null) {
  if (kase && (personHas(kase) || (await everRan(tx, kase.id)))) return []
  return liveWorkflows(tx, 'guest.said')
}

/** A colleague holds the conversation, or the case waits in Needs you: no workflow starts or acts. */
const personHas = (kase: Pick<CaseRow, 'status' | 'taken_over_by_id'>) => Boolean(kase.taken_over_by_id) || kase.status === 'needs_you'

/** The agent's choice: this case follows the workflow, from its first step. */
export const followWorkflowTool = tool({
  name: 'followWorkflow',
  description:
    'This case follows one of the live workflows in "workflows" (its id): call it after openCase, and nothing else. The workflow\'s steps do the rest; it starts at once.',
  parameters: z.object({ workflowId: z.uuid() }),
  whileColleagueHolds: 'suggest',
  endsDecision: true,
  async run(ctx, { workflowId }) {
    if (ctx.session.trigger.kind !== 'guest_message') return note(ctx, 'agent_tool_refused', 'A workflow starts only from a guest\'s message', { call: 'followWorkflow' })
    const kase = await ensureCase(ctx)
    if (!kase) return
    if (personHas(kase)) return note(ctx, 'agent_tool_refused', 'A person has this case: no workflow starts', { call: 'followWorkflow', workflowId })
    if (await everRan(ctx.tx, kase.id)) return note(ctx, 'agent_tool_refused', 'This case followed a workflow already', { call: 'followWorkflow', workflowId })
    const run = await insertRun(ctx.tx, kase.id, workflowId, ctx.stamp())
    if (!run) return note(ctx, 'agent_tool_refused', 'No live workflow with this id', { call: 'followWorkflow', workflowId })
    await insertEvent(
      ctx.tx,
      { caseId: kase.id, kind: 'workflow_started', actor: AGENT, visibility: 'internal', summary: `Following workflow "${run.name}" v${run.number}`, data: { runId: run.id, workflowId, versionId: run.version_id } },
      ctx.stamp(),
    )
    if (run.ruleId) await followRuleOnCase(ctx, kase, run.ruleId)
    ctx.out.changedCase(kase.id)
    await drive(ctx, run, null)
  },
})

/** How the agent says a workflow step is done: worked (yes, the goal reached) or failed (no, it cannot be reached). */
export const stepDoneTool = tool({
  name: 'stepDone',
  description: 'Say how this workflow step ended: "worked" (yes, or the goal is reached) or "failed" (no, or it cannot be reached).',
  parameters: z.object({ outcome: z.enum(['worked', 'failed']), why: z.string().max(500).optional() }),
  whileColleagueHolds: 'run',
  async run() {
    // Read by the runtime from the calls; nothing to write.
  },
})

// ---- Moving through the steps ------------------------------------------------

/** What a step's result looks like before it is recorded. */
type Result = StepResult & { stepId: string }

/**
 * Moves the run on: records `result` (the current step's outcome) and follows
 * the outcome's edge, running code steps until a step needs the model, a wait
 * parks the run, or the run ends. `result` null: start at the first step.
 */
async function drive(ctx: ToolCtx, run: LoadedRun, first: Result | null) {
  const wf = run.workflow
  const kase = ctx.session.kase
  if (!kase) return
  // A colleague holds the conversation: no step acts for them. The run stops, as when they took over.
  if (kase.taken_over_by_id) return endRunningRun(ctx.tx, { caseId: kase.id, status: 'stopped', why: 'a colleague holds the conversation' }, ctx.stamp)
  ctx.session.run = { id: run.id, limits: wf.limits }
  let result = first
  let current: Step | null = result ? (stepOf(wf, result.stepId) ?? null) : (wf.steps.find((s) => s.id === wf.start) ?? null)

  for (let i = 0; i < MAX_STEPS_PER_EVENT; i++) {
    if (!current) return giveUp(ctx, run, 'the workflow has no steps')
    if (result) {
      await record(ctx, run, current, result)
      const after = next(wf, current.id, result.outcome)
      if (after.kind === 'end') return finish(ctx, run, after.end)
      if (after.kind === 'no_path') return giveUp(ctx, run, `nothing follows "${current.title}" when it ${outcomeLabel(current.type, result.outcome)}`)
      current = after.step
    }
    const spec = STEP_TYPES[current.type]
    if (current.type === 'wait') {
      // The work it would wait for is done already (a step before closed the last job): no event will come.
      if (current.fields.for === 'job.changed' && (await workDone(ctx.tx, run.case_id))) {
        result = { stepId: current.id, outcome: 'worked', summary: 'Every job was done already' }
        continue
      }
      const minutes = current.fields.minutes ?? 60
      const until = minutesFrom(ctx.session.now, minutes)
      await park(ctx.tx, run.id, current.id, until)
      await recordWait(ctx, run, current, minutes, until)
      return
    }
    if (spec.needsModel) {
      await park(ctx.tx, run.id, current.id, null)
      ctx.wakes.push({ trigger: ctx.session.trigger, reservationId: kase.reservation_resource_id, caseId: kase.id, run: { runId: run.id, stepId: current.id, do: 'step' } })
      return
    }
    if (current.acts === 'asks' || (current.acts === 'asks_at_night' && isNight(ctx.session.now))) {
      await note(ctx, 'agent_suggested', `Workflow step "${current.title}" waits for a person's OK`, { runId: run.id, stepId: current.id })
      return giveUp(ctx, run, `"${current.title}" needs a person's OK first`)
    }
    result = { stepId: current.id, ...(await runCodeStep(ctx, run, current)) }
  }
  return giveUp(ctx, run, `it went through more than ${MAX_STEPS_PER_EVENT} steps at once`)
}

/**
 * What the run waits for, on the case's timeline for the agent's live view
 * (package 17): "Waiting until the guest says they are inside · after 10 min:
 * Hand to a person". The run's own timer decides what happens then.
 */
async function recordWait(ctx: ToolCtx, run: LoadedRun, step: Extract<Step, { type: 'wait' }>, minutes: number, until: Date) {
  const after = next(run.workflow, step.id, 'timed_out')
  const then = after.kind === 'step' ? after.step.title : 'the workflow ends'
  await insertEvent(
    ctx.tx,
    {
      caseId: run.case_id,
      kind: 'agent_waiting',
      actor: AGENT,
      visibility: 'internal',
      summary: `Waiting until ${step.fields.what || step.title.toLowerCase()} · after ${minutes} min: ${then}`,
      data: { for: 'workflow_wait', runId: run.id, stepId: step.id, escalateAt: until.toISOString() },
    },
    ctx.stamp(),
  )
}

/** One finished step: on the run, and on the case's timeline. */
async function record(ctx: ToolCtx, run: LoadedRun, step: Step, result: Result) {
  const at = ctx.stamp()
  const entry = { stepId: step.id, outcome: result.outcome, at: at.toISOString(), ...(result.summary ? { summary: result.summary } : {}), ...(result.jobId ? { jobId: result.jobId } : {}) }
  await appendStep(ctx.tx, run.id, entry)
  run.steps = [...run.steps, entry]
  await insertEvent(
    ctx.tx,
    {
      caseId: run.case_id,
      kind: 'workflow_step',
      actor: AGENT,
      visibility: 'internal',
      summary: `${step.title}: ${outcomeLabel(step.type, result.outcome)}`,
      ...(result.summary ? { why: result.summary } : {}),
      data: { runId: run.id, stepId: step.id, type: step.type, outcome: result.outcome },
    },
    at,
  )
  ctx.out.changedCase(run.case_id)
}

async function finish(ctx: ToolCtx, run: LoadedRun, end: 'resolved' | 'handed_to_person') {
  const at = ctx.stamp()
  if (!(await endRun(ctx.tx, run.id, end, at))) return
  await insertEvent(
    ctx.tx,
    { caseId: run.case_id, kind: 'workflow_ended', actor: AGENT, visibility: 'internal', summary: `Workflow "${run.name}" ${end === 'resolved' ? 'resolved the case' : 'handed the case to a person'}`, data: { runId: run.id, status: end } },
    at,
  )
}

/** The steps the run went through, for a handover note. */
const tried = (run: LoadedRun) =>
  run.steps.map((s) => {
    const step = stepOf(run.workflow, s.stepId)
    return step ? `${step.title} (${outcomeLabel(step.type, s.outcome)})` : s.stepId
  }).join(', ') || 'no steps yet'

/** The workflow cannot go on: a person takes the case, with what was tried. */
async function giveUp(ctx: ToolCtx, run: LoadedRun, why: string) {
  await handCaseToPerson(ctx, { reason: 'agent_unsure', note: `Workflow "${run.name}" stopped: ${why}. Tried: ${tried(run)}.` })
  await finish(ctx, run, 'handed_to_person')
}

/** A step code runs, through the agent's tools. */
async function runCodeStep(ctx: ToolCtx, run: LoadedRun, step: Step): Promise<StepResult> {
  const byName = (name: string) => ctx.agent.tools.find((t) => t.name === name)
  const asTool = async (name: string, args: Record<string, unknown>): Promise<StepResult> => {
    const t = byName(name)
    if (!t?.step) return { outcome: 'failed', summary: `${name} is not available here` }
    const parsed = t.parameters.safeParse(args)
    if (!parsed.success) return { outcome: 'failed', summary: `The step's fields do not fit ${name}` }
    // Agent control holds for workflow steps too: a tool switched off or over its limit fails the step,
    // and one that asks a person first cannot run on its own here.
    const gate = await gateFor(ctx, name)
    if (gate.do === 'refuse') {
      await note(ctx, 'agent_tool_refused', `Refused ${name}: ${gate.why}`, { call: name, runId: run.id, stepId: step.id })
      return { outcome: 'failed', summary: gate.why }
    }
    if (gate.do === 'hold') return { outcome: 'failed', summary: gate.why }
    const result = await t.step(ctx, parsed.data as never)
    if (result.outcome === 'worked') await recordCall(ctx, name, describeCallForTimeline(name, parsed.data), { call: name, args: parsed.data, runId: run.id, stepId: step.id })
    return result
  }
  switch (step.type) {
    case 'tell_guest':
      await sayToGuest(ctx, step.fields.message ?? '')
      return { outcome: 'worked' }
    case 'check_lock':
      return asTool('checkLock', { door: step.fields.door, minBatteryPercent: step.fields.minBatteryPercent })
    case 'unlock_door':
      return asTool('unlockDoor', { door: step.fields.door })
    case 'give_key_box_code':
      return asTool('giveBackupKey', {})
    case 'notify_on_call':
      return asTool('notifyOnCall', { who: step.fields.who, message: step.fields.message })
    case 'open_job': {
      const f = step.fields
      return asTool('openJob', { kind: f.kind, title: f.title, details: f.details || undefined, scope: f.scope, team: f.team, urgency: f.urgency, guestLine: f.guestLine || undefined })
    }
    case 'update_job':
      return updateJobStep(ctx, run, step)
    case 'send_email':
      return asTool('sendEmail', { to: step.fields.to, subject: step.fields.subject, body: step.fields.message })
    case 'book_technician': {
      const jobId = jobOpenedIn(run, step.fields.job)
      if (!jobId) return { outcome: 'failed', summary: `No job was opened in step ${step.fields.job ?? '…'}` }
      const result = await asTool('bookTechnician', { jobId, trade: step.fields.trade, note: step.fields.message || undefined })
      return result.outcome === 'worked' ? { ...result, jobId } : result
    }
    case 'hand_to_person':
      await handCaseToPerson(ctx, {
        reason: step.fields.reason === 'agent_unsure' ? 'agent_unsure' : 'rule',
        note: `${step.fields.note ? `${step.fields.note}. ` : ''}Workflow "${run.name}" tried: ${tried(run)}.`,
      })
      return { outcome: 'worked' }
    case 'resolve_case':
      if (step.fields.guestLine) await sayToGuest(ctx, step.fields.guestLine)
      await requestDone(ctx, `Workflow "${run.name}" resolved the case`)
      return { outcome: 'worked' }
    default:
      // Model steps and waits never get here (drive parks them).
      return { outcome: 'failed', summary: `${step.type} cannot run in code` }
  }
}

/** The job an earlier open_job step of the run opened (the latest, if it ran more than once). */
const jobOpenedIn = (run: LoadedRun, stepId: string | undefined) => [...run.steps].reverse().find((s) => s.stepId === stepId && s.jobId)?.jobId

async function updateJobStep(ctx: ToolCtx, run: LoadedRun, step: Extract<Step, { type: 'update_job' }>): Promise<StepResult> {
  const f = step.fields
  const jobId = jobOpenedIn(run, f.job)
  if (!jobId) return { outcome: 'failed', summary: `No job was opened in step ${f.job ?? '…'}` }
  const stay = ctx.session.stay
  let update: JobUpdate | null = null
  switch (f.change) {
    case 'hand_to':
      update = f.team && stay ? { kind: 'handTo', teamId: await teamFor(ctx.tx, stay.city, f.team as TeamRole), ...(f.reason ? { reason: f.reason } : {}) } : null
      break
    case 'urgency':
      update = f.urgency ? { kind: 'urgency', urgency: f.urgency, ...(f.reason ? { reason: f.reason } : {}) } : null
      break
    case 'cancel':
      update = { kind: 'cancel', reason: f.reason || `Workflow "${run.name}": no longer needed` }
      break
    case 'close':
      update = { kind: 'close', report: f.reason || `Workflow "${run.name}" closed it` }
      break
  }
  if (!update) return { outcome: 'failed', summary: 'The step does not say what to change' }
  const refusal = await updateJobAsAgent(ctx, jobId, update)
  return refusal ? { outcome: 'failed', summary: refusal.reason } : { outcome: 'worked', jobId }
}

// ---- Steps the model works ------------------------------------------------------

/** What the model is asked for on a run's step, and with which tools and level. */
export type StepPlan = { step: NonNullable<AgentContext['step']>; tools: Tool[]; level: AgentLevel; timeoutMs: number }

/**
 * Plans the model's part of a run wake: the step's instructions, only its
 * tools (plus stepDone), its level and time budget. Null when the run moved
 * on meanwhile, or the wake needs no model (a resume).
 */
export async function planStep(tx: Tx, wake: AgentWake, allTools: Tool[]): Promise<StepPlan | null> {
  if (!wake.run || wake.run.do === 'resume' || !wake.caseId) return null
  const run = await runningRun(tx, wake.caseId)
  if (!run || run.id !== wake.run.runId || run.current_step_id !== wake.run.stepId) return null
  const step = stepOf(run.workflow, wake.run.stepId)
  if (!step) return null
  const pick = (names: string[]) => [...allTools.filter((t) => names.includes(t.name)), stepDoneTool]
  const base = { workflow: run.name, title: step.title, limits: run.workflow.limits }
  const budget = { level: levelFor(run.workflow, step), timeoutMs: run.workflow.timeBudgetSeconds * 1000 }
  if (wake.run.do === 'check' && step.type === 'wait') {
    return { ...budget, step: { ...base, kind: 'check_wait', instructions: step.fields.what ?? '' }, tools: [stepDoneTool] }
  }
  switch (step.type) {
    case 'ask_guest':
      return { ...budget, step: { ...base, kind: 'ask_guest', instructions: step.fields.question ?? '' }, tools: pick(['reply']) }
    case 'branch':
      return { ...budget, step: { ...base, kind: 'branch', instructions: step.fields.condition ?? '' }, tools: [stepDoneTool] }
    case 'agent_decides':
      return { ...budget, step: { ...base, kind: 'agent_decides', instructions: step.fields.goal ?? '' }, tools: pick(toolsFor(step)) }
    default:
      return null
  }
}

/** The run decision handle.ts brings back: what the model proposed for the step, or nothing for a resume. */
export type RunDecision = { wake: AgentWake & { run: NonNullable<AgentWake['run']> }; calls: ToolCall[]; timedOut?: boolean; fetched?: (Fetched | undefined)[]; tools: Tool[] }

const stepDoneOf = (calls: ToolCall[]): Outcome | null => {
  const done = [...calls].reverse().find((c) => c.name === 'stepDone')
  const parsed = done ? stepDoneTool.parameters.safeParse(done.args) : null
  return parsed?.success ? (parsed.data as { outcome: Outcome }).outcome : null
}

/**
 * Applies a run decision in the apply transaction, on the case as it is now:
 * the run must still be on the step the wake was for, else nothing happens
 * (and a guest's message the run did not take goes to the agent).
 */
export async function applyRun(ctx: ToolCtx, decision: RunDecision) {
  const { wake } = decision
  const { runId, stepId } = wake.run
  const kase = ctx.session.kase
  const run = kase ? await runningRun(ctx.tx, kase.id, true) : null
  // What the run does not take (it moved on meanwhile, or the guest's message does not count) goes to the agent as usual.
  const freeAgent = () => {
    // A 'step' wake came after the event was handed to the run already: nothing more to answer.
    // A lock's or a partner's report already woke the agent beside the run (world.ts): not twice.
    const agentWokenToo = wake.trigger.kind === 'workflow_timer' || wake.trigger.kind === 'device' || wake.trigger.kind === 'partner_report'
    if (wake.run.do !== 'step' && !agentWokenToo) ctx.wakes.push({ trigger: wake.trigger, reservationId: wake.reservationId, caseId: wake.caseId, guestMessageId: wake.guestMessageId ?? null })
  }
  if (!run || run.id !== runId || (run.current_step_id ?? '') !== stepId) return freeAgent()
  if (wake.run.do === 'resume' && wake.run.outcome === 'deadline') {
    ctx.session.run = { id: run.id, limits: run.workflow.limits }
    return giveUp(ctx, run, `it ran longer than ${run.workflow.limits.handToPersonAfterMinutes} min, the workflow's limit`)
  }
  const step = stepOf(run.workflow, stepId)
  if (!step) return freeAgent()
  ctx.session.run = { id: run.id, limits: run.workflow.limits }

  switch (wake.run.do) {
    case 'resume': {
      const outcome = wake.run.outcome
      return drive(ctx, run, { stepId, outcome: outcome && outcome !== 'deadline' ? outcome : 'worked' })
    }
    case 'check': {
      // The guest wrote while the run waits for them: does it count?
      if (decision.timedOut || stepDoneOf(decision.calls) !== 'worked') return freeAgent()
      return drive(ctx, run, { stepId, outcome: 'worked' })
    }
    case 'step': {
      if (step.type === 'ask_guest' && run.waiting_until) return // asked already
      if (decision.timedOut) return drive(ctx, run, { stepId, outcome: 'timed_out', summary: 'The agent ran out of time' })
      const calls = decision.calls.filter((c) => c.name !== 'stepDone')
      await runCalls(ctx, calls, decision.tools, decision.fetched)
      if (step.type === 'ask_guest') {
        if (!calls.some((c) => c.name === 'reply')) await sayToGuest(ctx, step.fields.question ?? '')
        await park(ctx.tx, run.id, step.id, minutesFrom(ctx.session.now, step.fields.waitMinutes ?? 60))
        return
      }
      const said = stepDoneOf(decision.calls)
      const outcome: Outcome = step.type === 'branch' ? (said ?? 'failed') : (said ?? 'worked')
      return drive(ctx, run, { stepId, outcome })
    }
  }
}

/** The run of `caseId` when its time is up at `at`: the wake that moves it on, and the step it was on. */
export async function runDue(tx: Tx, caseId: string, at: Date): Promise<{ wake: NonNullable<AgentWake['run']>; stepTitle: string } | null> {
  const run = await runningRun(tx, caseId)
  const outcome = run && dueOutcome(run, at)
  if (!run || !outcome) return null
  const stepId = run.current_step_id ?? ''
  return { wake: { runId: run.id, stepId, do: 'resume', outcome }, stepTitle: stepOf(run.workflow, stepId)?.title ?? '' }
}
