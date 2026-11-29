// Try it: runs a workflow (a draft, or any version) against one of Arbio's
// scenarios before it is published, and answers the path it took. The
// scenario plays with the scripted agent and simulated locks, inside a
// transaction that is rolled back: no real case, job, message or SMS is left
// behind, and nobody else ever sees them.
import type { Actor, CaseEvent, CaseOutcome } from '../../domain/events/index.ts'
import { outcomeLabel, toVersionColumns, validate, type Issue, type Outcome, type StepType, type Workflow, type WorkflowRunStatus } from '../../domain/workflows/index.ts'
import { scriptedModel } from '../agent/index.ts'
import { createCasework, type Casework } from '../casework/index.ts'
import { fixedClock } from '../clock/index.ts'
import { doorTools } from '../doors/index.ts'
import { memoryLockStore, simulatedLocks, type LockRecord, type SimulatedLocks } from '../locks/index.ts'
import { sandbox, type Pg } from '../postgres/index.ts'

/** S01 heating, S02 late arrival with the dead lock, and S02 when the lock still answers. */
export const SCENARIOS = ['S01', 'S02', 'S02_lock_answers'] as const
export type Scenario = (typeof SCENARIOS)[number]

export type TryResult = {
  scenario: Scenario
  /** Did the scripted agent pick this workflow for the scenario's case (its trigger applies)? */
  followed: boolean
  /** How the run stands at the end of the scenario; null when it never started. */
  status: WorkflowRunStatus | null
  /** The steps the run went through, in order. */
  path: { stepId: string; title: string; type: StepType | null; outcome: Outcome; label: string; at: string; summary?: string }[]
  /** The step the run still waits on at the end, if any. */
  waitingOn: { stepId: string; title: string } | null
  /** What the guest read from the agent, in order. */
  guestSaw: string[]
  caseStatus: string | null
  /** What keeps the workflow from being published; it is tried anyway. */
  issues: Issue[]
}

// The people and places of the scenarios (data pack, jury-technical-documentation/user-scenarios.md).
const ANNA = 'rsv-3eeb36b503f1'
const CAMILLE = 'rsv-02979f46a940'
const DANIEL = 'rsv-198d6c3f0eda'
const JONAS = '8f743b3dd2a2a18bd68c8663'
const SOPHIE = 'ee1603d1d91df0af67ac0065'
const PM_BERLIN = '9b16942684b928b98f33f5f4'
const APARTMENT_LOCK = 'sml-a8eb8ee4c426'
const LOCKS: LockRecord[] = [
  { lockId: APARTMENT_LOCK, name: 'Lindenhof 11', kind: 'smart_lock', online: true, battery: 9, lastSeenAt: null },
  { lockId: 'sml-66f47d830895', name: 'Lindenhof gate', kind: 'pinpad', online: true, battery: null, lastSeenAt: null },
  { lockId: 'sml-32265bcdf9fd', name: 'Lindenhof front building door', kind: 'pinpad', online: true, battery: null, lastSeenAt: null },
]

const at = (time: string, day = '28') => `2026-11-${day}T${time}:00+01:00`
const guest = (reservationId: string): Actor => ({ kind: 'guest', reservationId })
const management = (personId: string): Actor => ({ kind: 'colleague', personId, teamId: PM_BERLIN, role: 'management' })

type World = { casework: Casework; pg: Pg; locks: SimulatedLocks; outcomes: CaseOutcome[] }

function player(world: World) {
  let n = 0
  const send = async (actor: Actor, body: Record<string, unknown>, time: string) => {
    n += 1
    const outcome = await world.casework.handle({ id: `try-${n}`, at: time, actor, ...body } as CaseEvent)
    world.outcomes.push(outcome)
    return outcome
  }
  return {
    send,
    said: (reservationId: string, text: string, time: string) => send(guest(reservationId), { type: 'guest.said', reservationId, text, channel: 'chat' }, time),
    job: (by: string, jobId: string, change: Record<string, unknown>, time: string) => send(management(by), { type: 'job.changed', jobId, change }, time),
  }
}

const rows = <T>(pg: Pg, fn: (tx: Parameters<Parameters<Pg['transaction']>[0]>[0]) => Promise<T>) => pg.transaction(fn)

/** The scenario's events, as the world would bring them; answers the guest whose case is followed. */
async function play(scenario: Scenario, world: World): Promise<string> {
  const p = player(world)
  if (scenario === 'S01') {
    await p.said(ANNA, 'The heating is off again, the boiler shows F.28. Our two year old son is cold.', at('10:20'))
    const caseJobs = () =>
      rows(world.pg, (tx) => tx<{ id: string; status: string; waiting_for: string | null; options: { id: string }[] | null }[]>`
        select j.id, j.status::text, j.waiting_for::text, j.decision_options as options from case_jobs cj join jobs j on j.id = cj.job_id
        join cases c on c.id = cj.case_id where c.reservation_resource_id = ${ANNA} order by j.created_at`)
    // Property Management decides on the offers, the technician comes, the repair is checked.
    for (const job of await caseJobs()) {
      if (job.waiting_for === 'decision' && job.options?.length) await p.job(JONAS, job.id, { kind: 'choose', optionId: job.options[0].id }, at('11:20'))
    }
    for (const job of await caseJobs()) {
      if (job.status === 'done' || job.status === 'cancelled') continue
      const report = { kind: 'report', outcome: 'fixed_on_site', report: 'Fixed on site' }
      if ((await p.job(JONAS, job.id, report, at('17:10'))).refused) {
        await p.job(JONAS, job.id, { kind: 'take' }, at('17:05'))
        await p.job(JONAS, job.id, report, at('17:10'))
      }
      await p.job(SOPHIE, job.id, { kind: 'check' }, at('17:30'))
    }
    await p.said(ANNA, 'Yes, it is warm again, thank you!', at('17:45'))
    return ANNA
  }
  const stuck = 'The door of the apartment does not open. The keypad blinks red. I am standing in the staircase with my suitcase.'
  if (scenario === 'S02') {
    const lockReport = (report: 'battery_critical' | 'unreachable', time: string) =>
      p.send({ kind: 'system', source: 'lock' }, { type: 'device.reported', lockId: APARTMENT_LOCK, report }, at(time))
    await world.locks.play(APARTMENT_LOCK, 'battery_critical')
    await lockReport('battery_critical', '18:30')
    await world.locks.play(APARTMENT_LOCK, 'unreachable')
    await lockReport('unreachable', '23:46')
    await p.said(DANIEL, stuck, at('23:47'))
    await p.said(DANIEL, "I'm inside now, thank you.", at('23:55'))
    return DANIEL
  }
  await p.said(DANIEL, stuck, at('22:30'))
  await p.said(DANIEL, "I'm inside now, thank you.", at('22:35'))
  return DANIEL
}

/**
 * Plays `scenario` with `workflow` as the only live workflow and answers the
 * path its run took. Everything happens in a sandbox that is rolled back.
 * Throws only when the database fails.
 */
export async function tryWorkflow(deps: { pg: Pg }, input: { scenario: Scenario; workflow: Workflow }): Promise<TryResult> {
  const issues = validate(input.workflow)
  return sandbox(deps.pg, async (pg) => {
    const columns = toVersionColumns(input.workflow)
    const workflowId = await pg.transaction(async (tx) => {
      // The scenario's guests start without an open case; the casework below offers only this workflow.
      const [wf] = await tx<{ id: string }[]>`insert into workflows (name) values ('Try it') returning id::text`
      const [version] = await tx<{ id: string }[]>`
        insert into workflow_versions (workflow_id, number, status, trigger, graph, level, time_budget_seconds, limits, published_at)
        values (${wf.id}, 1, 'published', ${tx.json(columns.trigger as never)}, ${tx.json(columns.graph as never)}, ${columns.level},
                ${columns.time_budget_seconds}, ${tx.json(columns.limits as never)}, now())
        returning id::text`
      await tx`update workflows set live_version_id = ${version.id} where id = ${wf.id}`
      const guests = [ANNA, CAMILLE, DANIEL]
      await tx`
        update workflow_runs set status = 'stopped', finished_at = now(), current_step_id = null, waiting_until = null
        where status = 'running' and case_id in (select id from cases where reservation_resource_id = any(${guests}))`
      // Resolved, as a colleague closes a case: out of Needs you, and nobody holds the conversation.
      await tx`
        update cases set status = 'resolved', resolved_at = now(), needs_you_reason = null, taken_over_by_id = null, taken_over_at = null
        where reservation_resource_id = any(${guests}) and status <> 'resolved'`
      return wf.id
    })
    const locks = simulatedLocks({ store: memoryLockStore(LOCKS), clock: fixedClock(at('18:30')) })
    const world: World = { casework: createCasework({ pg, model: scriptedModel, tools: doorTools({ locks }), workflows: { only: workflowId } }), pg, locks, outcomes: [] }
    const reservationId = await play(input.scenario, world)

    const [run] = await rows(pg, (tx) => tx<{ status: WorkflowRunStatus; current_step_id: string | null; steps: { stepId: string; outcome: Outcome; at: string; summary?: string }[]; case_status: string }[]>`
      select r.status, r.current_step_id, r.steps, c.status::text as case_status
      from workflow_runs r join cases c on c.id = r.case_id
      where c.reservation_resource_id = ${reservationId} and r.workflow_id = ${workflowId}
      order by r.started_at limit 1`)
    const stepOf = (id: string) => input.workflow.steps.find((s) => s.id === id)
    const guestSaw = world.outcomes.flatMap((o) => o.replies.filter((r) => r.reservationId === reservationId).map((r) => r.text))
    return {
      scenario: input.scenario,
      followed: Boolean(run),
      status: run?.status ?? null,
      path: (run?.steps ?? []).map((s) => {
        const step = stepOf(s.stepId)
        return {
          stepId: s.stepId,
          title: step?.title ?? s.stepId,
          type: step?.type ?? null,
          outcome: s.outcome,
          label: step ? outcomeLabel(step.type, s.outcome) : s.outcome,
          at: s.at,
          ...(s.summary ? { summary: s.summary } : {}),
        }
      }),
      waitingOn: run?.current_step_id ? { stepId: run.current_step_id, title: stepOf(run.current_step_id)?.title ?? run.current_step_id } : null,
      guestSaw,
      caseStatus: run?.case_status ?? null,
      issues,
    }
  })
}
