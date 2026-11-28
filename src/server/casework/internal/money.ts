// Money for FinOps (money_items): refunds and deposit claims handed over by
// other desks, and FinOps closing any money thing. Payments and company
// invoices follow the bookings in the database (see the money_items migration).
import type { MoneyRequest } from '../../../domain/events/index.ts'
import { doneLine, requestedLine, type MoneyKind } from '../../../domain/money/index.ts'
import { actorRow, type Ctx, type EventOf } from './context.ts'
import { refuse } from './outcome.ts'
import { insertEvent, type ActorRow } from './store.ts'

/**
 * Hands FinOps a refund or a deposit claim, inside the event's transaction,
 * and answers the new item's id (M-1001). The item is open on the FinOps desk
 * until FinOps marks it done. When it names a case or a job, their timeline
 * gets an internal line. One refund (and one claim) per job.
 *
 * `by` is who approved or asked for it (Priya in Guest Experience, a Property
 * Management colleague, or the agent). Refuses (rolling the event back) when
 * the reservation, case or job does not exist, the case is another guest's, or
 * the job already has one of this kind.
 */
export async function requestMoney(ctx: Ctx, request: MoneyRequest, by: ActorRow): Promise<string> {
  const { tx } = ctx
  const [stay] = await tx`select 1 from reservations where resource_id = ${request.reservationId}`
  if (!stay) return refuse('not_found', `no reservation ${request.reservationId}`)
  if (request.caseId) {
    const [kase] = await tx<{ reservation_resource_id: string }[]>`select reservation_resource_id from cases where id = ${request.caseId}`
    if (!kase) return refuse('not_found', `no case ${request.caseId}`)
    if (kase.reservation_resource_id !== request.reservationId) return refuse('not_allowed', `case ${request.caseId} is another guest's`)
  }
  if (request.jobId) {
    const [job] = await tx`select 1 from jobs where id = ${request.jobId}`
    if (!job) return refuse('not_found', `no job ${request.jobId}`)
  }

  const at = ctx.stamp()
  const [row] = await tx<{ id: string }[]>`
    insert into money_items (kind, reservation_resource_id, amount_eur, reason, details, photo_paths,
                             case_id, job_id, requested_by_id, source_key, created_at)
    values (${request.kind}, ${request.reservationId}, ${request.amountEur}, ${request.reason},
            ${request.kind === 'deposit_claim' ? (request.details ?? null) : null},
            ${request.kind === 'deposit_claim' ? request.photoPaths : []},
            ${request.caseId ?? null}, ${request.jobId ?? null}, ${by.personId ?? null},
            ${request.jobId ? `${request.kind}:${request.jobId}` : null}, ${at})
    on conflict (source_key) do nothing
    returning id`
  if (!row) return refuse('conflict', `job ${request.jobId} already has a ${request.kind.replace('_', ' ')} for FinOps`)

  if (request.caseId || request.jobId) {
    await insertEvent(
      tx,
      {
        caseId: request.caseId ?? null,
        jobId: request.jobId ?? null,
        kind: 'money_requested',
        actor: by,
        visibility: 'internal',
        summary: requestedLine(request.kind, request.amountEur, request.reason),
        data: { moneyItemId: row.id, kind: request.kind, amountEur: request.amountEur },
      },
      ctx.stamp(),
    )
    if (request.caseId) ctx.out.changedCase(request.caseId)
    if (request.jobId) ctx.out.changedJob(request.jobId)
  }
  return row.id
}

/** Guest Experience hands FinOps a refund; Property Management (or Guest Experience) a deposit claim. */
export async function moneyRequested(ctx: Ctx<EventOf<'money.requested'>>) {
  const { actor, item } = ctx.event
  if (actor.kind === 'colleague' && actor.role === 'management' && item.kind !== 'deposit_claim') {
    return refuse('not_allowed', 'refunds are approved by Guest Experience')
  }
  await requestMoney(ctx, item, actorRow(actor))
}

/** FinOps marks a money thing done: paid, charged, claimed or sent. Once. */
export async function moneyDone(ctx: Ctx<EventOf<'money.done'>>) {
  const { tx, event } = ctx
  const [item] = await tx<{ kind: MoneyKind; status: 'open' | 'done'; amount_eur: string; case_id: string | null; job_id: string | null }[]>`
    select kind, status, amount_eur, case_id, job_id from money_items where id = ${event.itemId} for update`
  if (!item) return refuse('not_found', `no money item ${event.itemId}`)
  if (item.status === 'done') return refuse('conflict', `${event.itemId} is already done`)

  const by = actorRow(event.actor)
  await tx`
    update money_items set status = 'done', done_at = ${ctx.stamp()}, done_by_id = ${by.personId ?? null}, done_note = ${event.note ?? null}
    where id = ${event.itemId}`

  if (item.case_id || item.job_id) {
    await insertEvent(
      tx,
      {
        caseId: item.case_id,
        jobId: item.job_id,
        kind: 'money_done',
        actor: by,
        visibility: 'internal',
        summary: doneLine(item.kind, Number(item.amount_eur)),
        ...(event.note ? { why: event.note } : {}),
        data: { moneyItemId: event.itemId },
      },
      ctx.stamp(),
    )
    if (item.case_id) ctx.out.changedCase(item.case_id)
    if (item.job_id) ctx.out.changedJob(item.job_id)
  }
}
