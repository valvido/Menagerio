// Parking: the agent books the unit's garage space for a guest
// (data/HOW_WE_WORK.md, process 4; S05, S14), under the rules in src/domain/parking.
//
//   bookParking     the agent's tool: checks the parking calendar, offers the
//                   nights and the price, and on the guest's yes holds the
//                   space with the reservation number, opens the payment for
//                   FinOps and emails the guest the payment link. No space:
//                   the guest hears where else to park.
//   parkingPaid     FinOps marked the payment done (money.done): the hold
//                   becomes a booking, and only now does the guest get the
//                   garage instructions.
//   parkingTimers   a hold waiting for its payment (time.passed): one
//                   reminder, then the hold is released.
//
// What often goes wrong (process 4): a booking before the payment shows the
// guest the access instructions, and they park without paying. Here nothing
// the guest reads before the payment holds the instructions.
import { z } from 'zod'
import { alternativeFrom, decideParking, GARAGE_FEE, holdTimer, nightCount, type Nights, type SpaceUse } from '../../../domain/parking/index.ts'
import { berlinDate, whenForGuest } from '../../../domain/time/index.ts'
import type { Tx } from '../../postgres/index.ts'
import { NOT_CURRENT_STATES } from '../../sessions/index.ts'
import { AGENT, type Ctx } from './context.ts'
import { insertEvent, insertMessage, type CaseRow } from './store.ts'
import { tool } from './tool.ts'
import { ensureCase, handCaseToPerson, note, requestDone, sayToGuest, type ToolCtx } from './tools.ts'

type Json = unknown
const obj = (v: Json): Record<string, Json> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, Json>) : {})
const str = (v: Json): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const num = (v: Json): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** "€60", "€42.50". */
const money = (amount: number) => `€${Number.isInteger(amount) ? amount : amount.toFixed(2)}`
/** "Saturday 28 November", as the guest reads a date. */
const day = (date: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${date}T12:00:00Z`)).replace(',', '')
const nightsLine = (n: Nights) => `${nightCount(n)} night${nightCount(n) === 1 ? '' : 's'}, ${day(n.from)} to ${day(n.to)}`

/** The stay, the unit's space and who else uses it: what the parking rules and the guest's messages need. */
type ParkingCalendar = {
  reservationId: string
  current: boolean
  arrivalDate: string
  departureDate: string
  unitId: string
  unitName: string
  guestEmail: string | null
  space: { name: string; eurPerNight: number | null } | null
  /** How to get into the garage: told to the guest only once the space is paid. */
  accessInstructions: string | null
  alternative: string | null
  uses: SpaceUse[]
  /** `on_booking`: the space is an extra on a booking not paid yet: no instructions until it is. */
  own: { status: 'held'; expiresAt: Date; amountEur: number } | { status: 'on_booking' } | { status: 'booked' } | null
}

/** One car per space and night: what is read here is still true when the hold is written. */
async function lockSpace(tx: Tx, unitId: string) {
  await tx`select pg_advisory_xact_lock(hashtext(${'parking:' + unitId}))`
}

async function loadCalendar(tx: Tx, reservationId: string): Promise<ParkingCalendar | null> {
  const [r] = await tx<{ arrival: string; departure: string; lifecycle: string; doc: Json; unit_id: string; unit_name: string; unit_doc: Json; parent: string | null }[]>`
    select r.arrival_date::text as arrival, r.departure_date::text as departure, r.lifecycle_state as lifecycle, r.doc,
           u.resource_id as unit_id, u.name as unit_name, u.doc as unit_doc, u.parent_pms_id as parent
    from reservations r join units u on u.resource_id = r.unit_resource_id where r.resource_id = ${reservationId}`
  if (!r) return null
  // The building and the property above the unit, nearest first.
  const layers = await tx<{ doc: Json }[]>`
    select doc from properties where ${r.parent ?? ''} = pms_id or ${r.parent ?? ''} like pms_id || '.%' order by length(pms_id) desc`
  const parkingNote = (doc: Json) => obj(obj(obj(doc).accessInfo).parking)
  const spaceName = str(obj(obj(obj(r.unit_doc).profile).facilities).parking)
  const fee = layers
    .flatMap((l) => (Array.isArray(obj(obj(l.doc).profile).fees) ? (obj(obj(l.doc).profile).fees as Json[]) : []))
    .map(obj)
    .find((f) => str(f.name) === GARAGE_FEE && (f.type === undefined || f.type === 'per_night'))
  const ownSpaceNote = [parkingNote(r.unit_doc), ...layers.map((l) => parkingNote(l.doc))].find((n) => str(n.instructions) && num(n.numberOfSpaces) !== 0)

  const current = !NOT_CURRENT_STATES.includes(r.lifecycle as never)
  const space = spaceName ? { name: spaceName, eurPerNight: fee ? num(fee.amount) : null } : null
  let uses: SpaceUse[] = []
  let own: ParkingCalendar['own'] = null
  if (space) {
    const holds = await tx<{ reservation: string; from: string; to: string; status: 'held' | 'booked'; expires_at: Date; amount: string }[]>`
      select reservation_resource_id as reservation, nights_from::text as from, nights_to::text as to, status::text as status, expires_at, amount_eur as amount
      from parking_holds where unit_resource_id = ${r.unit_id} and space = ${space.name} and status in ('held', 'booked')`
    // Bookings that bought the space with the reservation: Arbio's extra names no space, so one on this unit is this space.
    // Paid: the extra says so, or (Arbio's own extras say nothing) the whole booking is paid.
    const bought = await tx<{ reservation: string; from: string; to: string; paid: boolean }[]>`
      select r.resource_id as reservation,
             coalesce(e ->> 'from', r.arrival_date::text) as from, coalesce(e ->> 'to', r.departure_date::text) as to,
             coalesce(e ->> 'status', case when r.payment_state = 'paid' then 'paid' else 'unpaid' end) = 'paid' as paid
      from reservations r cross join lateral jsonb_array_elements(coalesce(r.doc #> '{pricing,extras}', '[]'::jsonb)) e
      where e ->> 'name' = ${GARAGE_FEE} and r.lifecycle_state <> all(${NOT_CURRENT_STATES as unknown as string[]})
        and (e ->> 'space' = ${space.name} or (e ->> 'space' is null and r.unit_resource_id = ${r.unit_id}))`
    uses = [...holds, ...bought].filter((u) => u.reservation !== reservationId).map((u) => ({ reservationId: u.reservation, from: u.from, to: u.to }))
    const mine = holds.find((h) => h.reservation === reservationId)
    own = mine
      ? mine.status === 'held'
        ? { status: 'held', expiresAt: mine.expires_at, amountEur: Number(mine.amount) }
        : { status: 'booked' }
      : bought.some((b) => b.reservation === reservationId)
        ? { status: bought.some((b) => b.reservation === reservationId && b.paid) ? 'booked' : 'on_booking' }
        : null
  }
  return {
    reservationId,
    current,
    arrivalDate: r.arrival,
    departureDate: r.departure,
    unitId: r.unit_id,
    unitName: r.unit_name,
    guestEmail: str(obj(obj(r.doc).guest).email),
    space,
    accessInstructions: ownSpaceNote ? str(ownSpaceNote.instructions) : null,
    alternative: alternativeFrom(layers.map((l) => ({ instructions: str(parkingNote(l.doc).instructions), numberOfSpaces: num(parkingNote(l.doc).numberOfSpaces) }))),
    uses,
    own,
  }
}

/** Queues an email to the guest (the dispatch worker's fake sender) and writes it on the case's timeline. The same one twice is one email. */
async function emailGuest(ctx: Ctx, input: { to: string | null; caseId: string; subject: string; body: string; dedupeKey: string }) {
  if (!input.to) return
  const [row] = await ctx.tx<{ id: string }[]>`
    insert into notifications (channel, to_address, case_id, subject, body, dedupe_key)
    values ('email', ${input.to}, ${input.caseId}, ${input.subject}, ${input.body}, ${input.dedupeKey})
    on conflict (dedupe_key) do nothing returning id::text`
  if (!row) return
  await insertEvent(
    ctx.tx,
    { caseId: input.caseId, kind: 'email_sent', actor: AGENT, visibility: 'internal', summary: `Email to the guest: ${input.subject}`, data: { notificationId: row.id, to: 'the guest', address: input.to, subject: input.subject, body: input.body } },
    ctx.stamp(),
  )
}

/** Writes to the guest outside the agent's decision (a payment, a timer), as the agent. */
async function tellGuest(ctx: Ctx, reservationId: string, caseId: string, body: string) {
  await insertMessage(ctx.tx, { reservationId, caseId, author: AGENT, visibility: 'guest', body }, ctx.stamp())
  ctx.out.replies.push({ reservationId, caseId, text: body })
}

/** Whether the case holds nothing but this request: no job, and no guest message besides the one that asked. */
async function onlyThisRequest(ctx: ToolCtx, kase: CaseRow): Promise<boolean> {
  const [row] = await ctx.tx<{ other: number }[]>`
    select (select count(*) from messages m where m.case_id = ${kase.id} and m.author_kind = 'guest' and m.id::text <> ${ctx.session.guestMessageId ?? ''})
         + (select count(*) from case_jobs cj where cj.case_id = ${kase.id}) as other`
  return Number(row.other) === 0
}

/** `ownCase`: the case held nothing but this request when it was offered, so the hold ends it. */
type Offer = Nights & { priceEur: number; space: string; ownCase: boolean }

/** The offer the guest has not answered yet: the last thing that happened to parking on the case. */
async function openOffer(tx: Tx, caseId: string): Promise<Offer | null> {
  const [row] = await tx<{ kind: string; data: Offer }[]>`
    select kind, data from events
    where case_id = ${caseId} and visibility = 'internal' and kind in ('parking_offered', 'parking_held', 'parking_refused')
    order by occurred_at desc, id desc limit 1`
  return row?.kind === 'parking_offered' ? row.data : null
}

/** Decisions in which an offer was just made: the guest has not read it, so nothing in the same decision accepts it. */
const offeredNow = new WeakSet<object>()

async function line(ctx: Ctx, caseId: string, kind: string, summary: string, data: Record<string, unknown> = {}) {
  await insertEvent(ctx.tx, { caseId, kind, actor: AGENT, visibility: 'internal', summary, data }, ctx.stamp())
  ctx.out.changedCase(caseId)
}

async function guestLine(ctx: Ctx, caseId: string, kind: string, text: string) {
  await insertEvent(ctx.tx, { caseId, kind, actor: AGENT, visibility: 'guest', guestLine: text }, ctx.stamp())
}

/** Opens the hold, the payment FinOps closes, and emails the payment link. Answers the hold's id. */
async function hold(ctx: ToolCtx, cal: ParkingCalendar, kase: CaseRow, h: { space: string; nights: Nights; priceEur: number; remindAt: Date; expiresAt: Date }, ownCase: boolean) {
  const { tx } = ctx
  const [row] = await tx<{ id: string }[]>`
    insert into parking_holds (reservation_resource_id, unit_resource_id, space, nights_from, nights_to, amount_eur, case_id, held_at, remind_at, expires_at)
    values (${cal.reservationId}, ${cal.unitId}, ${h.space}, ${h.nights.from}::date, ${h.nights.to}::date, ${h.priceEur}, ${kase.id}, ${ctx.stamp()}, ${h.remindAt}, ${h.expiresAt})
    returning id::text`
  const reason = `${h.space}, ${nightsLine(h.nights)}: payment link`
  const [item] = await tx<{ id: string }[]>`
    insert into money_items (kind, reservation_resource_id, amount_eur, reason, case_id, due_on, source_key, created_at)
    values ('payment', ${cal.reservationId}, ${h.priceEur}, ${reason}, ${kase.id}, ${berlinDate(h.expiresAt)}::date, ${'parking:' + row.id}, ${ctx.stamp()})
    returning id`
  await tx`update parking_holds set money_item_id = ${item.id} where id = ${row.id}::uuid`

  const until = whenForGuest(h.expiresAt, ctx.session.now)
  await line(ctx, kase.id, 'parking_held', `Held ${h.space} for ${cal.reservationId}: ${nightsLine(h.nights)}, ${money(h.priceEur)}. Payment ${item.id} open for FinOps; released ${until} if not paid.`, {
    holdId: row.id,
    moneyItemId: item.id,
    ...h.nights,
    priceEur: h.priceEur,
    space: h.space,
  })
  await guestLine(ctx, kase.id, 'parking_held', `Garage space held for you until ${until}: pay with the link in your email.`)
  // The payment link only: how to get into the garage follows once it is paid.
  if (!cal.guestEmail) await line(ctx, kase.id, 'parking_no_email', `The booking has no email address: send the guest the payment link for ${money(h.priceEur)} (payment ${item.id}) by hand.`)
  await emailGuest(ctx, {
    to: cal.guestEmail,
    caseId: kase.id,
    subject: `Payment link: ${h.space} · ${cal.unitName}`,
    body: `${h.space} at ${cal.unitName}, ${nightsLine(h.nights)}: ${money(h.priceEur)}. We hold it for your booking ${cal.reservationId} until ${until}; pay with the payment link in this email. Once it is paid, you get the garage instructions.`,
    dedupeKey: `parking:${row.id}:payment_link`,
  })
  await sayToGuest(
    ctx,
    `Done: ${h.space} is held for you until ${until}. I sent the payment link for ${money(h.priceEur)} to your email. As soon as it is paid, I send you here how to get into the garage.`,
  )
  // The guest's part is done: the booking (or the release) follows by itself and is told on this case.
  if (ownCase) await requestDone(ctx, `Done at once: held ${h.space}, payment link sent`)
}

export const bookParking = tool({
  name: 'bookParking',
  description:
    'The guest asks for a parking space or a garage for their car. Checks the parking calendar in code: whether their apartment has a space of ours and whether it is free for the nights left of the stay, and tells the guest the price per night; when the guest says yes to that offer, call it again with accept: true and it holds the space and emails the payment link. The garage instructions reach the guest by themselves once the payment is in. With no space or a full garage it tells the guest where else to park. The guest is told the result, so do not reply about it yourself, and do not hand it to a person or open a job.',
  parameters: z.object({
    accept: z.boolean().optional().describe('true only when the guest\'s message says yes to the parking offer made before'),
  }),
  whileColleagueHolds: 'suggest',
  async run(ctx, args) {
    const { session } = ctx
    if (session.trigger.kind !== 'guest_message' || !session.stay) {
      return note(ctx, 'agent_tool_refused', 'Refused bookParking: only when a guest asks', { call: 'bookParking' })
    }
    const [unit] = await ctx.tx<{ unit: string }[]>`select unit_resource_id as unit from reservations where resource_id = ${session.stay.reservationId}`
    if (unit) await lockSpace(ctx.tx, unit.unit)
    const cal = await loadCalendar(ctx.tx, session.stay.reservationId)
    const kase = cal && (await ensureCase(ctx, { title: `Parking · ${cal.unitName}`, guestTitle: 'Parking', urgency: 'low' }))
    if (!cal || !kase) return
    const open = offeredNow.has(session) ? null : await openOffer(ctx.tx, kase.id)
    const decision = decideParking({
      requester: ctx.event.actor,
      stay: cal,
      space: cal.space && { unitId: cal.unitId, ...cal.space },
      uses: cal.uses,
      own: cal.own ? (cal.own.status === 'booked' ? 'booked' : 'held') : null,
      alternative: cal.alternative,
      accepted: args.accept === true && open ? open : null,
      now: session.now,
    })
    const refused = async (reason: string, summary: string, text: string | null) => {
      await line(ctx, kase.id, 'parking_refused', summary, { reason })
      if (text) await sayToGuest(ctx, text)
    }

    switch (decision.do) {
      case 'refuse':
        return refused(
          decision.reason,
          `No parking booked: ${decision.reason === 'stay_over' ? 'no night of the stay is left' : decision.reason === 'not_current' ? 'the reservation is not current' : 'the request did not come from the signed-in guest of this stay'}`,
          decision.reason === 'stay_over' ? 'Your stay has no nights left, so I cannot book parking for it.' : null,
        )
      case 'already': {
        if (decision.status === 'booked') {
          // Paid: the instructions are theirs.
          await line(ctx, kase.id, 'parking_told', 'Told the guest their paid garage space and how to get in')
          return sayToGuest(ctx, `Your garage space is booked and paid.${cal.accessInstructions ? ` How to get in: ${cal.accessInstructions}` : ''}`)
        }
        if (cal.own?.status === 'on_booking') {
          await line(ctx, kase.id, 'parking_told', 'Told the guest the garage space is on their booking, instructions once the booking is paid')
          return sayToGuest(ctx, 'The garage space is already on your booking. How to get into the garage follows here as soon as your booking is paid.')
        }
        const own = cal.own as { expiresAt: Date; amountEur: number }
        await line(ctx, kase.id, 'parking_told', 'Told the guest their held garage space waits for the payment')
        return sayToGuest(
          ctx,
          `Your garage space is held for you until ${whenForGuest(own.expiresAt, session.now)}, waiting for the payment link we sent to your email (${money(own.amountEur)}). As soon as it is paid, I send you here how to get into the garage.`,
        )
      }
      case 'no_space': {
        const elsewhere = decision.alternative
          ? `What you can do instead: ${decision.alternative}`
          : 'The easiest is a public parking garage nearby: tell me if you would like me to look one up for you.'
        const text =
          decision.reason === 'taken'
            ? `I am sorry, the garage space of ${cal.unitName} is already taken on some of your nights. ${elsewhere}`
            : `I am sorry, ${cal.unitName} has no parking space of ours. ${elsewhere}`
        return refused(decision.reason, `No parking booked: ${decision.reason === 'taken' ? `${cal.space?.name} is held or booked by another stay on some of the nights` : 'the apartment has no parking space of ours'}. ${decision.alternative ? 'Told the guest the alternative from the building notes.' : 'No alternative in the building notes: suggested a public garage.'}`, text)
      }
      case 'hand_over':
        await refused(decision.reason, 'No parking booked by the agent: the garage space has no price per night', null)
        await sayToGuest(ctx, 'There is a garage space with your apartment. A colleague sets it up with you and writes to you here.')
        return handCaseToPerson(ctx, {
          reason: 'rule',
          note: `The guest asks for ${cal.space?.name ?? 'the garage space'} (${cal.unitName}). It is free for the stay, but the property names no "${GARAGE_FEE}" price per night: hold it and send the payment link by hand; the garage instructions only once paid.`,
        })
      case 'offer':
        offeredNow.add(session)
        await line(ctx, kase.id, 'parking_offered', `Offered ${decision.space}: ${nightsLine(decision.nights)}, ${money(decision.priceEur)}`, {
          ...decision.nights,
          priceEur: decision.priceEur,
          space: decision.space,
          ownCase: await onlyThisRequest(ctx, kase),
        } satisfies Offer)
        return sayToGuest(
          ctx,
          `Yes, ${decision.space} is free for your stay: ${nightsLine(decision.nights)}, ${money(decision.priceEur)} (${money(decision.priceEur / decision.count)} per night). I can hold it for you and send you a payment link; the garage instructions follow once it is paid. Shall I hold it?`,
        )
      case 'hold':
        return hold(ctx, cal, kase, decision, open?.ownCase ?? false)
    }
  },
})

type HoldRow = {
  id: string
  reservation: string
  space: string
  from: string
  to: string
  status: 'held' | 'booked' | 'released'
  amount: string
  case_id: string
  money_item_id: string | null
  remind_at: Date
  expires_at: Date
  reminded: boolean
}

/** The hold with this id or this payment, locked until the transaction ends. */
async function lockHold(tx: Tx, by: { id: string } | { moneyItemId: string }): Promise<HoldRow | undefined> {
  const rows = await tx<{ id: string }[]>`
    select id::text from parking_holds
    where ${'id' in by ? tx`id = ${by.id}::uuid` : tx`money_item_id = ${by.moneyItemId}`}
    for update`
  if (!rows[0]) return undefined
  const [row] = await tx<HoldRow[]>`
    select id::text, reservation_resource_id as reservation, space, nights_from::text as from, nights_to::text as to,
           status::text as status, amount_eur as amount, case_id, money_item_id, remind_at, expires_at,
           reminded_at is not null as reminded
    from parking_holds where id = ${rows[0].id}::uuid`
  return row
}

/**
 * FinOps marked `itemId` done. When it is a held garage space's payment, the
 * hold becomes a booking: the reservation gets the paid extra, and the guest
 * gets the garage instructions in the chat and by email. Nothing for any other item.
 */
export async function parkingPaid(ctx: Ctx, itemId: string) {
  const { tx } = ctx
  const h = await lockHold(tx, { moneyItemId: itemId })
  if (!h || h.status !== 'held') return
  const at = ctx.stamp()
  await tx`update parking_holds set status = 'booked', booked_at = ${at} where id = ${h.id}::uuid`
  const extra = { name: GARAGE_FEE, space: h.space, from: h.from, to: h.to, amount: Number(h.amount), currency: 'EUR', status: 'paid', moneyItemId: itemId, addedAt: at.toISOString(), addedBy: 'agent' }
  await tx`
    update reservations set doc = jsonb_set(doc, '{pricing,extras}', coalesce(doc #> '{pricing,extras}', '[]'::jsonb) || ${tx.json([extra] as never)}::jsonb, true)
    where resource_id = ${h.reservation}`

  const cal = await loadCalendar(tx, h.reservation)
  const nights = { from: h.from, to: h.to }
  const how = cal?.accessInstructions ? ` How to get in: ${cal.accessInstructions}` : ' A colleague sends you how to get in.'
  await line(ctx, h.case_id, 'parking_booked', `Payment ${itemId} in: ${h.space} booked for ${nightsLine(nights)}. Garage instructions sent to the guest.`, { holdId: h.id, moneyItemId: itemId })
  await guestLine(ctx, h.case_id, 'parking_booked', `Garage space booked: ${nightsLine(nights)}.`)
  await tellGuest(ctx, h.reservation, h.case_id, `Your payment is in: ${h.space} is yours, ${nightsLine(nights)}.${how}`)
  await emailGuest(ctx, {
    to: cal?.guestEmail ?? null,
    caseId: h.case_id,
    subject: `Your garage space: ${h.space} · ${cal?.unitName ?? ''}`.trim(),
    body: `Thank you, your payment of ${money(Number(h.amount))} is in. ${h.space} is booked for you, ${nightsLine(nights)}.${how}`,
    dedupeKey: `parking:${h.id}:access`,
  })
  if (!cal?.accessInstructions) await line(ctx, h.case_id, 'parking_no_instructions', `No garage instructions for ${h.space} in the unit or building notes: send the guest how to get in.`)
}

/**
 * The case's holds waiting for a payment whose time came (`at`): the reminder
 * once, then the release, which closes the payment as not owed. Answers how
 * many it reminded or released.
 */
export async function parkingTimers(ctx: Ctx, caseId: string, at: Date): Promise<number> {
  const { tx } = ctx
  // The payment first, then the hold: the same order as FinOps marking it done.
  const waiting = await tx<{ id: string; money_item_id: string | null }[]>`
    select id::text, money_item_id from parking_holds where case_id = ${caseId} and status = 'held' and remind_at <= ${at} order by held_at`
  let acted = 0
  for (const w of waiting) {
    if (w.money_item_id) await tx`select 1 from money_items where id = ${w.money_item_id} for update`
    const h = await lockHold(tx, { id: w.id })
    if (!h || h.status !== 'held') continue
    const due = holdTimer({ remindAt: h.remind_at, expiresAt: h.expires_at, reminded: h.reminded }, at)
    if (!due) continue
    acted += 1
    const [guest] = await tx<{ email: string | null }[]>`select doc -> 'guest' ->> 'email' as email from reservations where resource_id = ${h.reservation}`
    const nights = { from: h.from, to: h.to }
    if (due === 'remind') {
      const until = whenForGuest(h.expires_at, at)
      await tx`update parking_holds set reminded_at = ${ctx.stamp()} where id = ${h.id}::uuid`
      await line(ctx, caseId, 'parking_reminded', `Reminded the guest to pay for ${h.space}: released ${until} if not paid`, { holdId: h.id })
      await tellGuest(ctx, h.reservation, caseId, `A reminder: ${h.space} is held for you until ${until}. Please pay the ${money(Number(h.amount))} with the payment link in your email, or the space goes back to the calendar.`)
      await emailGuest(ctx, {
        to: guest?.email ?? null,
        caseId,
        subject: `Reminder: payment link for ${h.space}`,
        body: `${h.space}, ${nightsLine(nights)}: ${money(Number(h.amount))}. It is held for your booking ${h.reservation} until ${until}. Please pay with the payment link in our earlier email.`,
        dedupeKey: `parking:${h.id}:reminder`,
      })
      continue
    }
    await tx`update parking_holds set status = 'released', released_at = ${ctx.stamp()} where id = ${h.id}::uuid`
    if (h.money_item_id) {
      await tx`
        update money_items set status = 'done', done_at = ${ctx.stamp()}, done_note = 'Not paid in time: the garage hold was released, nothing to charge'
        where id = ${h.money_item_id} and status = 'open'`
    }
    await line(ctx, caseId, 'parking_released', `Not paid in time: released ${h.space} (${nightsLine(nights)})${h.money_item_id ? `, payment ${h.money_item_id} closed` : ''}`, { holdId: h.id })
    await guestLine(ctx, caseId, 'parking_released', 'Garage space released: the payment did not arrive in time.')
    await tellGuest(ctx, h.reservation, caseId, `The payment for ${h.space} did not arrive in time, so I released the space. If you still need it, write here and I check the calendar again.`)
  }
  return acted
}

/** The holds waiting for a payment, for the timers: when each needs its reminder or its release. */
export async function holdsWaiting(tx: Tx): Promise<{ id: string; caseId: string; remindAt: Date; expiresAt: Date; reminded: boolean }[]> {
  return tx`
    select id::text, case_id as "caseId", remind_at as "remindAt", expires_at as "expiresAt", reminded_at is not null as reminded
    from parking_holds where status = 'held' order by remind_at, id`
}
