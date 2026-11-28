// Events from outside: smart locks, outside companies and building
// management, and timers. Package 8 plays them from Arbio's situations.
import { berlinDate } from '../../../domain/time/index.ts'
import { openLockJob, wakeAgent } from './agent.ts'
import { actorRow, type Ctx, type EventOf } from './context.ts'
import { refuse } from './outcome.ts'
import { loadStay } from './stay.ts'
import { insertEvent } from './store.ts'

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
  if (!lock.reservation_id) return // nobody arrives with this lock: nothing to prevent

  const stay = await loadStay(tx, lock.reservation_id)
  if (!stay || stay.departureDate < berlinDate(new Date(event.at))) return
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
    trigger: { kind: 'device', lockName: lock.name, report: event.report, batteryLevel: lock.battery_level },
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
  const [kase] = event.caseId ? await tx<{ reservation_resource_id: string; status: string }[]>`select reservation_resource_id, status from cases where id = ${event.caseId}` : []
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
  if (kase && kase.status !== 'resolved') {
    wakeAgent(ctx, {
      trigger: { kind: 'partner_report', from: event.from, channel: event.channel, text: event.text, jobId: event.jobId ?? null },
      reservationId: kase.reservation_resource_id,
      caseId: event.caseId!,
    })
  }
}

/** A due time or a wait ran out: an overdue job goes on the timeline. */
export async function timePassed(ctx: Ctx<EventOf<'time.passed'>>) {
  const { tx, event } = ctx
  if (event.jobId) {
    const [job] = await tx<{ status: string; due_at: Date }[]>`select status, due_at from jobs where id = ${event.jobId}`
    if (!job) return refuse('not_found', `no job ${event.jobId}`)
    if (job.status === 'done' || (event.reason === 'due' && job.due_at > new Date(event.at))) return
    await insertEvent(
      tx,
      { jobId: event.jobId, caseId: event.caseId ?? null, kind: event.reason === 'due' ? 'job_overdue' : 'wait_over', actor: actorRow(event.actor), visibility: 'internal', summary: event.reason === 'due' ? 'Overdue' : 'The wait is over' },
      ctx.stamp(),
    )
    ctx.out.changedJob(event.jobId)
    return
  }
  if (!(await tx`select 1 from cases where id = ${event.caseId!}`).length) return refuse('not_found', `no case ${event.caseId}`)
  await insertEvent(tx, { caseId: event.caseId!, kind: 'wait_over', actor: actorRow(event.actor), visibility: 'internal', summary: 'The wait is over' }, ctx.stamp())
  ctx.out.changedCase(event.caseId!)
}
