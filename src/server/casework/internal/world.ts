// Events from outside: smart locks, outside companies and building
// management, and timers. Package 8 plays them from Arbio's situations.
import { readAnswer } from '../../../domain/building/index.ts'
import { isClosed, type JobStatus } from '../../../domain/jobs/index.ts'
import { berlinDate } from '../../../domain/time/index.ts'
import { openLockJob, wakeAgent } from './agent.ts'
import { actorRow, type Ctx, type EventOf } from './context.ts'
import { refuse } from './outcome.ts'
import { openCasesOf } from './jobs.ts'
import { resumeRunWaitingFor } from './run-store.ts'
import { runDue } from './runtime.ts'
import { loadStay } from './stay.ts'
import { expireOffers } from './moves.ts'
import { parkingTimers } from './parking.ts'
import { insertEvent } from './store.ts'
import { escalateWait } from './waits.ts'

/**
 * A smart lock reports a problem. The agent sees whose stay the lock serves
 * today or next and acts before the guest is stuck, e.g. an urgent job to
 * change the batteries before arrival (S02, 18:30). The guest is not told.
 */
export async function deviceReported(ctx: Ctx<EventOf<'device.reported'>>) {
  const { tx, event } = ctx
  const [lock] = await tx<{ name: string; battery_level: number | null; unit_id: string | null; reservation_id: string | null }[]>`
    select s.name, s.battery_level,
           (select r.unit_resource_id from access_codes a join reservations r on r.resource_id = a.reservation_resource_id
             where a.smart_lock_resource_id = s.resource_id limit 1) as unit_id,
           (select a.reservation_resource_id from access_codes a
             where a.smart_lock_resource_id = s.resource_id and a.status <> 'expired' and a.valid_until >= ${event.at}
             order by a.valid_from limit 1) as reservation_id
    from smart_locks s where s.resource_id = ${event.lockId}`
  if (!lock) return refuse('not_found', `no lock ${event.lockId}`)
  // The lock log: whose code opened the gate, the apartment lock not answering (package 17).
  await tx`
    insert into lock_log (lock_id, reservation_resource_id, report, battery, occurred_at)
    values (${event.lockId}, coalesce((select resource_id from reservations where resource_id = ${event.codeOf ?? null}), ${lock.reservation_id}), ${event.report}, ${lock.battery_level}, ${ctx.stamp()})`
  if (!lock.reservation_id) return // nobody arrives with this lock: nothing to prevent

  const stay = await loadStay(tx, lock.reservation_id)
  if (!stay || stay.departureDate < berlinDate(new Date(event.at))) return
  // A workflow run of this stay waiting for a lock report moves on.
  const trigger = { kind: 'device', lockName: lock.name, report: event.report, batteryLevel: lock.battery_level } as const
  for (const kase of await tx<{ id: string }[]>`select id from cases where reservation_resource_id = ${stay.reservationId} and status <> 'resolved'`) {
    await resumeRunWaitingFor(ctx, kase.id, 'device.reported', trigger)
  }
  // While a job opened for this lock is open, every report goes on its timeline.
  const open = await openLockJob(tx, event.lockId)
  if (open) {
    await insertEvent(tx, { jobId: open, kind: 'device_reported', actor: actorRow(event.actor), visibility: 'internal', summary: `${lock.name}: ${event.report.replace('_', ' ')}` }, ctx.stamp())
    ctx.out.changedJob(open)
    return
  }
  // Only a dying battery needs the agent; a code used or a short outage does not.
  if (event.report !== 'battery_critical') return
  wakeAgent(ctx, {
    trigger,
    reservationId: stay.reservationId,
    caseId: null,
    lockId: event.lockId,
  })
}

/**
 * An outside company or building management called, texted or emailed: it
 * goes on the timeline for colleagues. When it is about a case, the agent
 * acts on it, e.g. puts a technician's offered times up for Property
 * Management to decide (S01, 11:40).
 */
export async function partnerReported(ctx: Ctx<EventOf<'partner.reported'>>) {
  const { tx, event } = ctx
  if (event.jobId && !(await tx`select 1 from jobs where id = ${event.jobId}`).length) refuse('not_found', `no job ${event.jobId}`)
  const [kase] = event.caseId ? await tx<{ reservation_resource_id: string | null; status: string }[]>`select reservation_resource_id, status from cases where id = ${event.caseId}` : []
  if (event.caseId && !kase) refuse('not_found', `no case ${event.caseId}`)
  await insertEvent(
    tx,
    {
      caseId: event.caseId ?? null,
      jobId: event.jobId ?? null,
      kind: 'partner_reported',
      actor: actorRow(event.actor),
      visibility: 'internal',
      summary: `${event.from}: ${event.text}`,
      data: { from: event.from, channel: event.channel },
    },
    ctx.stamp(),
  )
  if (event.jobId) ctx.out.changedJob(event.jobId)
  if (event.caseId) ctx.out.changedCase(event.caseId)
  // Only the building service's own event carries the building management's answer for the guest; a partner's text that merely starts the same way does not.
  const fromBuilding = event.actor.kind === 'system' && event.actor.source === 'building' ? readAnswer(event.text) : null
  const trigger = {
    kind: 'partner_report',
    from: event.from,
    channel: event.channel,
    text: event.text,
    jobId: event.jobId ?? null,
    ...(fromBuilding ? { buildingAnswer: fromBuilding } : {}),
  } as const
  if (kase && kase.status !== 'resolved') {
    wakeAgent(ctx, { trigger, reservationId: kase.reservation_resource_id, caseId: event.caseId! })
  }
  // A workflow run waiting for a partner's report moves on: the case's, or those of the cases the job serves.
  const waiting = event.caseId ? [event.caseId] : event.jobId ? await openCasesOf(tx, event.jobId) : []
  for (const caseId of waiting) await resumeRunWaitingFor(ctx, caseId, 'partner.reported', trigger)
}

/**
 * A due time or a wait ran out. An overdue job, or an urgent or high job
 * nobody took, goes on the timeline of the job and of each open case it
 * serves, and wakes the agent for the first of those cases: it may raise the
 * urgency, hand the job to another team or hand the case to a person.
 */
export async function timePassed(ctx: Ctx<EventOf<'time.passed'>>) {
  const { tx, event } = ctx
  if (event.jobId) {
    const [job] = await tx<{ status: JobStatus; due_at: Date; title: string }[]>`select status, due_at, title from jobs where id = ${event.jobId}`
    if (!job) return refuse('not_found', `no job ${event.jobId}`)
    if (isClosed(job.status) || (event.reason === 'due' && job.due_at > new Date(event.at))) return
    const kind = event.reason === 'due' ? 'job_overdue' : 'wait_over'
    const summary = event.reason === 'due' ? 'Overdue' : 'Nobody took the job yet'
    await insertEvent(tx, { jobId: event.jobId, caseId: event.caseId ?? null, kind, actor: actorRow(event.actor), visibility: 'internal', summary }, ctx.stamp())
    ctx.out.changedJob(event.jobId)
    const cases = await tx<{ id: string; reservation_resource_id: string | null }[]>`
      select c.id, c.reservation_resource_id from case_jobs cj join cases c on c.id = cj.case_id
      where cj.job_id = ${event.jobId} and c.status <> 'resolved' order by c.id`
    for (const kase of cases) {
      if (kase.id === event.caseId) continue // its line is the one above
      await insertEvent(tx, { caseId: kase.id, kind, actor: actorRow(event.actor), visibility: 'internal', summary: `${event.jobId} ${job.title}: ${summary}`, data: { jobId: event.jobId } }, ctx.stamp())
      ctx.out.changedCase(kase.id)
    }
    // One decision per job, not one per case it serves: a building job would otherwise be escalated several times.
    if (cases[0]) {
      wakeAgent(ctx, {
        trigger: { kind: 'job_timer', jobId: event.jobId, jobTitle: job.title, reason: event.reason === 'due' ? 'overdue' : 'not_taken' },
        reservationId: cases[0].reservation_resource_id,
        caseId: cases[0].id,
      })
    }
    return
  }
  const [kase] = await tx<{ status: string; reservation_resource_id: string }[]>`select status, reservation_resource_id from cases where id = ${event.caseId!}`
  if (!kase) return refuse('not_found', `no case ${event.caseId}`)
  const at = new Date(event.at)
  // An offer that ran out: no answer is not a yes. Do not return early before runDue:
  // a workflow run's deadline/wait timer on the same case must still fire on the same tick.
  const expired = await expireOffers(ctx, event.caseId!, at)
  // A garage space held for a payment: the reminder, or the release (src/domain/parking).
  const parked = await parkingTimers(ctx, event.caseId!, at)
  // A workflow run's wait ran out, or the run is past its hand-over limit: the run moves on.
  const due = kase.status === 'resolved' ? null : await runDue(tx, event.caseId!, at)
  if (due) {
    wakeAgent(ctx, { trigger: { kind: 'workflow_timer', stepTitle: due.stepTitle }, reservationId: kase.reservation_resource_id, caseId: event.caseId!, run: due.wake })
  }
  if (expired > 0 || parked > 0 || due) return
  // The agent waited for the guest to say they are inside, and heard nothing: a person takes over (package 17).
  if (await escalateWait(ctx, event.caseId!)) return
  if (kase.status !== 'waiting_on_guest') return
  await insertEvent(tx, { caseId: event.caseId!, kind: 'wait_over', actor: actorRow(event.actor), visibility: 'internal', summary: 'The wait is over' }, ctx.stamp())
  ctx.out.changedCase(event.caseId!)
}
