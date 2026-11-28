// Workflow runs as casework reads and writes them: one run per case at most,
// pinned to the workflow version it started with. Every function takes the
// event's transaction.
import { CLOSED_STATUSES } from '../../../domain/jobs/index.ts'
import { fromVersionColumns, type RunStep, type Step, type TriggerEvent, type VersionColumns, type Workflow, type WorkflowRunStatus } from '../../../domain/workflows/index.ts'
import type { Trigger } from '../../agent/index.ts'
import type { Tx } from '../../postgres/index.ts'
import type { AgentWake } from './agent.ts'
import type { Ctx } from './context.ts'
import { insertEvent, type Stamp } from './store.ts'

export type RunRow = {
  id: string
  case_id: string
  workflow_id: string
  version_id: string
  status: WorkflowRunStatus
  current_step_id: string | null
  waiting_until: Date | null
  steps: RunStep[]
  started_at: Date
  /** Last change to the run: a step recorded, a wait or a model step parked. */
  updated_at: Date
}

/** A run with the workflow version it follows. */
export type LoadedRun = RunRow & { workflow: Workflow; name: string; number: number; ruleId: string | null }

/** A live workflow that may apply to a new case. */
export type Candidate = { id: string; name: string; topic: string; condition: string }

async function versionOf(tx: Tx, versionId: string): Promise<{ workflow: Workflow; name: string; number: number; ruleId: string | null } | null> {
  const [row] = await tx<(VersionColumns & { name: string; number: number; rule_id: string | null })[]>`
    select v.trigger, v.graph, v.level, v.time_budget_seconds, v.limits, v.number, w.name, w.rule_id::text
    from workflow_versions v join workflows w on w.id = v.workflow_id where v.id = ${versionId}`
  if (!row) return null
  const parsed = fromVersionColumns(row)
  return parsed.ok ? { workflow: parsed.value, name: row.name, number: row.number, ruleId: row.rule_id } : null
}

/**
 * The case's running workflow run, with its version; null when it has none.
 * `lock`: held until the transaction ends, so one event at a time moves it on.
 */
export async function runningRun(tx: Tx, caseId: string, lock = false): Promise<LoadedRun | null> {
  const rows = lock
    ? await tx<RunRow[]>`
        select id::text, case_id, workflow_id::text, version_id::text, status, current_step_id, waiting_until, steps, started_at, updated_at
        from workflow_runs where case_id = ${caseId} and status = 'running' for update`
    : await tx<RunRow[]>`
        select id::text, case_id, workflow_id::text, version_id::text, status, current_step_id, waiting_until, steps, started_at, updated_at
        from workflow_runs where case_id = ${caseId} and status = 'running'`
  const run = rows[0]
  if (!run) return null
  const version = await versionOf(tx, run.version_id)
  return version ? { ...run, ...version } : null
}

/** Has this case ever followed a workflow? A case picks a workflow once, when it opens. */
export async function everRan(tx: Tx, caseId: string): Promise<boolean> {
  return (await tx`select 1 from workflow_runs where case_id = ${caseId} limit 1`).length > 0
}

/** The live published workflows that start on this kind of event. */
export async function liveWorkflows(tx: Tx, event: TriggerEvent): Promise<Candidate[]> {
  return tx<Candidate[]>`
    select w.id::text, w.name, coalesce(v.trigger ->> 'topic', '') as topic, coalesce(v.trigger ->> 'condition', '') as condition
    from workflows w join workflow_versions v on v.id = w.live_version_id
    where v.status = 'published' and v.trigger ->> 'event' = ${event}
    order by w.name`
}

/** Starts a run of the workflow's live version for the case. Null when the workflow is off or its version does not read. */
export async function insertRun(tx: Tx, caseId: string, workflowId: string, at: Date): Promise<LoadedRun | null> {
  const [live] = await tx<{ id: string }[]>`
    select v.id::text from workflows w join workflow_versions v on v.id = w.live_version_id
    where w.id = ${workflowId} and v.status = 'published'`
  if (!live) return null
  const version = await versionOf(tx, live.id)
  if (!version) return null
  const [run] = await tx<RunRow[]>`
    insert into workflow_runs (case_id, workflow_id, version_id, started_at, updated_at)
    values (${caseId}, ${workflowId}, ${live.id}, ${at}, ${at})
    returning id::text, case_id, workflow_id::text, version_id::text, status, current_step_id, waiting_until, steps, started_at, updated_at`
  return { ...run, ...version }
}

/** The step the run is on now, and until when it waits (null: not waiting for anything with a deadline). */
export async function park(tx: Tx, runId: string, stepId: string, waitingUntil: Date | null) {
  await tx`update workflow_runs set current_step_id = ${stepId}, waiting_until = ${waitingUntil} where id = ${runId}`
}

/** Appends a finished step to the run's record. */
export async function appendStep(tx: Tx, runId: string, step: RunStep) {
  await tx`update workflow_runs set steps = steps || ${tx.json([step] as never)}::jsonb where id = ${runId}`
}

/** Ends the run, if it is still running. Answers whether it was. */
export async function endRun(tx: Tx, runId: string, status: Exclude<WorkflowRunStatus, 'running'>, at: Date): Promise<boolean> {
  const rows = await tx`
    update workflow_runs set status = ${status}, finished_at = ${at}, current_step_id = null, waiting_until = null
    where id = ${runId} and status = 'running' returning id`
  return rows.length > 0
}

const ENDED: Record<Exclude<WorkflowRunStatus, 'running'>, string> = {
  resolved: 'resolved the case',
  handed_to_person: 'handed the case to a person',
  stopped: 'stopped',
}

/**
 * Ends the case's running run from outside the run: a colleague took over,
 * the agent handed the case to a person, or the case was closed. Writes it on
 * the timeline. Nothing when the case runs no workflow.
 */
export async function endRunningRun(
  tx: Tx,
  input: { caseId: string; status: Exclude<WorkflowRunStatus, 'running'>; why: string },
  stamp: Stamp,
) {
  const [run] = await tx<{ id: string; name: string }[]>`
    select r.id::text, w.name from workflow_runs r join workflows w on w.id = r.workflow_id
    where r.case_id = ${input.caseId} and r.status = 'running' for update of r`
  if (!run) return
  const at = stamp()
  if (!(await endRun(tx, run.id, input.status, at))) return
  await insertEvent(
    tx,
    { caseId: input.caseId, kind: 'workflow_ended', actor: { kind: 'agent' }, visibility: 'internal', summary: `Workflow "${run.name}" ${ENDED[input.status]}: ${input.why}`, data: { runId: run.id, status: input.status } },
    at,
  )
}

/** The step of the workflow with this id. */
export const stepOf = (workflow: Workflow, stepId: string): Step | undefined => workflow.steps.find((s) => s.id === stepId)

/** What the run's current step waits for, or null when it waits for nothing an event brings. */
export type Waiting =
  | { for: 'guest.said'; counts: string | null }
  | { for: 'job.changed' | 'time' | 'device.reported' | 'partner.reported' | 'time.passed' }

export function waitingOf(run: LoadedRun): Waiting | null {
  const step = run.current_step_id ? stepOf(run.workflow, run.current_step_id) : undefined
  if (!step) return null
  if (step.type === 'ask_guest') return run.waiting_until ? { for: 'guest.said', counts: null } : null
  if (step.type !== 'wait') return null
  const kind = step.fields.for ?? 'time'
  if (kind === 'guest.said') return { for: 'guest.said', counts: step.fields.what?.trim() || null }
  return { for: kind }
}

/** An event a run's wait step can be waiting for and that ends it. */
export type AwaitedEvent = 'guest.said' | 'job.changed' | 'device.reported' | 'partner.reported'

/** The run of `caseId` if it waits for this kind of event; the wake that hands the event to it. */
export async function runWaitingFor(tx: Tx, caseId: string, kind: AwaitedEvent): Promise<{ wake: NonNullable<AgentWake['run']> } | null> {
  const run = await runningRun(tx, caseId)
  const waiting = run && waitingOf(run)
  if (!run || !waiting || waiting.for !== kind || !run.current_step_id) return null
  const counts = waiting.for === 'guest.said' ? waiting.counts : null
  return { wake: { runId: run.id, stepId: run.current_step_id, do: counts ? 'check' : 'resume', outcome: 'worked' } }
}

/**
 * The event `kind` happened for the case: if its run waits for it, asks for
 * the agent to move the run on (no model: a resume). Answers whether it did.
 */
export async function resumeRunWaitingFor(ctx: Ctx, caseId: string, kind: Exclude<AwaitedEvent, 'guest.said'>, trigger: Trigger): Promise<boolean> {
  const [kase] = await ctx.tx<{ reservation_resource_id: string | null; status: string }[]>`select reservation_resource_id, status::text from cases where id = ${caseId}`
  if (!kase || kase.status === 'resolved') return false
  const waiting = await runWaitingFor(ctx.tx, caseId, kind)
  if (!waiting) return false
  ctx.wakes.push({ trigger, reservationId: kase.reservation_resource_id, caseId, run: waiting.wake })
  return true
}

/** Has every job serving the case closed (done or cancelled)? False when it has none. */
export async function workDone(tx: Tx, caseId: string): Promise<boolean> {
  const [row] = await tx<{ total: number; open: number }[]>`
    select count(*)::int as total, count(*) filter (where j.status::text <> all(${[...CLOSED_STATUSES]}))::int as open
    from case_jobs cj join jobs j on j.id = cj.job_id where cj.case_id = ${caseId}`
  return row.total > 0 && row.open === 0
}
