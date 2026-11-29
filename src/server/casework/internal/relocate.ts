// Relocate (the Central Ops calendar, plan package 19; data/HOW_WE_WORK.md §10):
// Central Ops holds a free flat for a guest who has to move, e.g. one of the
// two guests of a double booking, and offers it to them. Built on the moves
// rules (src/domain/moves) and the move job: the options are prepared in code
// as for the agent's findAnotherPlace, the flat Central Ops picked is chosen
// on the job, and that choice becomes the guest's one offer. The guest says
// yes or no on their request, as for any move.
//
// The flat is held before anybody is told (§10 step 4): the offer that holds
// it and the lines the guest reads are written in one transaction, and the
// database refuses two holds on one flat for the same nights.
import { moveOptionId, nightsToCover, prepareMoveOptions } from '../../../domain/moves/index.ts'
import { berlinDate } from '../../../domain/time/index.ts'
import { NOT_CURRENT_STATES } from '../../sessions/index.ts'
import { actorRow, type Ctx, type EventOf } from './context.ts'
import { changeJob, createJob, type OnJobUpdate } from './jobs.ts'
import { freeFlats, loadMoveStay } from './moves.ts'
import { refuse } from './outcome.ts'
import { insertCase, insertEvent, lockOpenCase, lockReservation } from './store.ts'

const REASON = {
  double_booking: { title: 'Double booking', guestTitle: 'Your booking' },
  flat_unusable: { title: 'Flat cannot be used', guestTitle: 'Your booking' },
} as const

/** Days before the first night under which a relocation is high urgency. */
const SOON_DAYS = 2

export async function moveHeld(ctx: Ctx<EventOf<'move.held'>>, onUpdate: OnJobUpdate) {
  const { tx, event } = ctx
  if (event.actor.kind !== 'colleague' || event.actor.role !== 'central_ops') return refuse('not_allowed', 'only Central Ops relocates a guest')
  await lockReservation(tx, event.reservationId, ctx.stamp)
  const [booking] = await tx<{ arrival: string; current: boolean }[]>`
    select arrival_date::text as arrival, lifecycle_state <> all(${NOT_CURRENT_STATES as unknown as string[]}) as current
    from reservations where resource_id = ${event.reservationId}`
  const stay = booking ? await loadMoveStay(tx, event.reservationId) : null
  if (!booking || !stay) return refuse('not_found', `no reservation ${event.reservationId}`)
  if (!booking.current) return refuse('conflict', 'this booking is cancelled')
  const today = berlinDate(new Date(event.at))
  const nights = nightsToCover({ today: booking.arrival > today ? booking.arrival : today, departureDate: stay.departureDate, coveredUntil: null, tonightOnly: false })
  if (!nights) return refuse('conflict', 'this stay is over')

  // One move at a time for a stay: one already open is decided on the Moves desk.
  const [open] = await tx<{ id: string }[]>`
    select id from jobs where kind = 'move' and reservation_resource_id = ${event.reservationId} and status not in ('done', 'cancelled') limit 1`
  if (open) return refuse('conflict', `a move is already open for this stay (${open.id})`)

  const options = prepareMoveOptions({ stay, flats: await freeFlats(tx, stay, nights), nights, today, include: event.unitId })
  const optionId = moveOptionId(event.unitId)
  const option = options.find((o) => o.id === optionId)
  if (!option) return refuse('conflict', 'this flat is not free for those nights, does not fit everyone, or its building has an open problem')

  const reason = REASON[event.reason]
  const firstNight = new Date(`${nights.from}T12:00:00Z`).getTime()
  const urgency = firstNight - new Date(`${today}T12:00:00Z`).getTime() <= SOON_DAYS * 86_400_000 ? 'high' : 'medium'
  const kase = await lockOpenCase(tx, event.reservationId)
  const caseId = kase?.id ?? (await insertCase(tx, { reservationId: event.reservationId, title: `${reason.title} · ${stay.unitName}`, guestTitle: reason.guestTitle, urgency }, ctx.stamp()))
  if (!kase) {
    await insertEvent(tx, { caseId, kind: 'case_opened', actor: actorRow(event.actor), visibility: 'internal', summary: `Opened by Central Ops: ${reason.title.toLowerCase()} in ${stay.unitName}` }, ctx.stamp())
  }
  ctx.out.changedCase(caseId)

  const jobId = await createJob(ctx, {
    draft: {
      kind: 'move',
      title: `${reason.title} · ${stay.unitName}`,
      details: `${stay.guestName}, ${stay.guests} guest${stay.guests === 1 ? '' : 's'}, from ${nights.from} to ${nights.to}. Central Ops held ${option.offer?.title.replace(/^Move to /, '') ?? 'a flat'}.`,
      target: { scope: 'reservation', reservationId: event.reservationId },
      handedToId: event.actor.teamId,
      urgency,
      decisionOptions: options,
    },
    caseIds: [caseId],
    actor: actorRow(event.actor),
    guestLine: { caseId, text: event.message },
    alertOnCall: false,
    data: { reason: event.reason, reservationId: event.reservationId },
  })
  await insertEvent(tx, { caseId, jobId, kind: 'move_requested', actor: actorRow(event.actor), visibility: 'internal', summary: `Central Ops held a flat for ${stay.guestName}: ${option.label}`, why: reason.title }, ctx.stamp())
  // The flat Central Ops picked is chosen on the job: it becomes the guest's one offer, and the flat is held from now on.
  await changeJob(ctx, jobId, { kind: 'choose', optionId }, onUpdate)
}
