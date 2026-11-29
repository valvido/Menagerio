// timers: time passing is an event too. On an interval, finds the jobs past
// their due time, urgent jobs nobody took, and cases waiting on the guest too
// long, workflow runs whose wait ran out or that ran past their limit, and
// garage spaces held for a payment that need a reminder or a release. It
// sends each one time.passed into casework, once. Reads the time
// from the clock seam, so under the world player's clock the demo's evening
// runs its timers at the demo's time.
import type { CaseEvent, CaseOutcome } from '../../domain/events/index.ts'
import { modelStepGivenUpAt } from '../../domain/workflows/index.ts'
import { holdsWaiting, runOutWaits, type Casework } from '../casework/index.ts'
import type { Clock } from '../clock/index.ts'
import type { Pg } from '../postgres/index.ts'
import { timersDue, type OpenJob, type OpenOffer, type RunningRun, type WaitingCase } from './internal/due.ts'

export { GUEST_WAIT_MS, TAKE_WITHIN_MS, timersDue, type OpenJob, type OpenOffer, type RunningRun, type Timer, type WaitingCase, type WaitingHold } from './internal/due.ts'

export type Timers = {
  /** Sends every timer that ran out by now, in order; answers what casework made of each. */
  tick(): Promise<CaseOutcome[]>
  /** Ticks every `everyMs` until stopped. A tick that fails is logged and the next one tries again. */
  start(): void
  stop(): void
}

export function createTimers(deps: { pg: Pg; casework: Pick<Casework, 'handle'>; clock: Clock; everyMs?: number }): Timers {
  const { pg, casework, clock } = deps
  let handle: ReturnType<typeof setInterval> | null = null
  let running = false

  async function tick(): Promise<CaseOutcome[]> {
    const now = clock.now()
    const { jobs, cases, runs, offers, waits, holds } = await pg.transaction(async (tx) => {
      // handedAt: when the team that has the job got it, so a job handed on is "not taken" again for the new team.
      const jobs = await tx<(Omit<OpenJob, 'sent'> & { sentDue: boolean; sentWait: boolean })[]>`
        select j.id, j.status::text, j.urgency::text, j.held_by_id as "heldById", j.due_at as "dueAt", h.handed_at as "handedAt",
               exists (select 1 from events e where e.job_id = j.id and e.kind = 'job_overdue' and e.occurred_at >= j.due_at) as "sentDue",
               exists (select 1 from events e where e.job_id = j.id and e.kind = 'wait_over' and e.occurred_at >= h.handed_at) as "sentWait"
        from jobs j
        cross join lateral (
          select greatest(j.created_at, coalesce(max(e.occurred_at), j.created_at)) as handed_at
          from events e where e.job_id = j.id and e.kind = 'job_handed_to'
        ) h
        where j.status not in ('done', 'cancelled')
        order by j.due_at, j.id`
      const cases = await tx<WaitingCase[]>`
        select c.id, c.updated_at as "waitingSince",
               exists (select 1 from events e where e.case_id = c.id and e.kind = 'wait_over' and e.occurred_at >= c.updated_at) as "sentWaitOver"
        from cases c where c.status = 'waiting_on_guest' order by c.updated_at, c.id`
      const runRows = await tx<(RunningRun & { updatedAt: Date; timeBudgetSeconds: number })[]>`
        select r.id::text, r.case_id as "caseId", r.current_step_id as "stepId", r.waiting_until as "waitingUntil",
               r.updated_at as "updatedAt", v.time_budget_seconds as "timeBudgetSeconds",
               r.started_at + make_interval(mins => coalesce((v.limits ->> 'handToPersonAfterMinutes')::int, 30)) as "handOverAt"
        from workflow_runs r join workflow_versions v on v.id = r.version_id
        where r.status = 'running' order by r.started_at, r.id`
      const offers = await tx<OpenOffer[]>`
        select id::text, case_id as "caseId", answer_by as "answerBy" from offers where status = 'open' order by answer_by, id`
      const runs = runRows.map(({ updatedAt, timeBudgetSeconds, ...run }): RunningRun => ({
        ...run,
        givenUpAt: run.waitingUntil ? null : modelStepGivenUpAt(updatedAt, timeBudgetSeconds),
      }))
      // The agent waited for the guest to say they are inside, and the time ran out (package 17).
      const waits = await runOutWaits(tx, now)
      // Garage spaces held for a payment (src/domain/parking): the reminder, then the release.
      const holds = await holdsWaiting(tx)
      return { jobs, cases, runs, offers, waits, holds }
    })
    const due = timersDue({
      jobs: jobs.map(({ sentDue, sentWait, ...job }) => ({ ...job, sent: { due: sentDue, waitOver: sentWait } })),
      cases,
      runs,
      offers,
      holds,
      now,
    })
    for (const wait of waits) due.push({ caseId: wait.caseId, reason: 'wait_over', key: `${wait.caseId}:inside_wait:${wait.id}` })
    const outcomes: CaseOutcome[] = []
    for (const timer of due) {
      const { key, ...about } = timer
      const event = { id: `timer:${key}`, at: now.toISOString(), actor: { kind: 'system', source: 'timer' }, type: 'time.passed', ...about } as CaseEvent
      outcomes.push(await casework.handle(event))
    }
    return outcomes
  }

  return {
    tick,
    start() {
      if (handle) return
      handle = setInterval(() => {
        if (running) return // one tick at a time
        running = true
        tick()
          .catch((error) => console.error('timers: tick failed', error))
          .finally(() => (running = false))
      }, deps.everyMs ?? 30_000)
    },
    stop() {
      if (handle) clearInterval(handle)
      handle = null
    },
  }
}
