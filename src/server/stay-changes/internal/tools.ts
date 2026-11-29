// The agent's tools for changing a stay without a person: check out later,
// stay longer. Each checks the rules in code against the unit's calendar,
// tells the guest what is possible and what it costs, and books only what the
// guest accepted. A booked change moves the cleaning and the door codes with it.
import { z } from 'zod'
import {
  addToTimeline,
  emailFor,
  ensureCase,
  freeFlats,
  handCaseToPerson,
  loadMoveStay,
  note,
  requestDone,
  sayToGuest,
  teamFor,
  tool,
  type ActorRow,
  type Tool,
  type ToolCtx,
} from '../../casework/index.ts'
import { downgradeOf, rankFlats } from '../../../domain/moves/index.ts'
import type { Tx } from '../../postgres/index.ts'
import {
  addDays,
  decideExtension,
  decideLateCheckOut,
  extensionElsewhere,
  LATE_CHECK_OUT_EUR_PER_HOUR,
  LONG_STAY_NIGHTS,
  type Elsewhere,
  type ExtensionDecision,
  type WhoRefusal,
} from './rules.ts'
import { LATE_CHECK_OUT_EXTRA, loadStayCalendar, lockUnitCalendar, writeStayChange, type StayCalendar } from './stay-calendar.ts'

const AGENT: ActorRow = { kind: 'agent' }

type Change = 'late_check_out' | 'extension'
/** What the guest was offered. An extension in another apartment also names it (unitId) and the first night there (from). */
type Offer = { change: Change; until: string | null; priceEur: number | null; ownCase: boolean; unitId?: string | null; unitName?: string | null; from?: string | null }
type Kase = NonNullable<Awaited<ReturnType<typeof ensureCase>>>

const WHO_TEXT: Record<WhoRefusal, string> = {
  not_the_guest: 'the request did not come from the signed-in guest of this stay',
  not_current: 'the reservation is not current',
  stay_over: 'the guest has already checked out',
}

const money = (amount: number, currency: string) => `${currency === 'EUR' ? '€' : `${currency} `}${Number.isInteger(amount) ? amount : amount.toFixed(2)}`
/** "Tuesday 1 December", as the guest reads a date. */
const day = (date: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${date}T12:00:00Z`)).replace(',', '')
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
const shifted = (time: string, by: number) => {
  const m = minutes(time) + by
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** The stay of the guest who wrote, with its unit's calendar locked; null when nobody asked. */
async function guestStay(ctx: ToolCtx, call: string): Promise<StayCalendar | null> {
  const { session } = ctx
  if (session.trigger.kind !== 'guest_message' || !session.stay) {
    await note(ctx, 'agent_tool_refused', `Refused ${call}: only when a guest asks`, { call })
    return null
  }
  await lockUnitCalendar(ctx.tx, session.stay.reservationId)
  return loadStayCalendar(ctx.tx, session.stay.reservationId)
}

/** Whether the case holds nothing but this request: no job, and no guest message besides the one that asked. */
async function onlyThisRequest(ctx: ToolCtx, kase: Kase): Promise<boolean> {
  const [row] = await ctx.tx<{ other: number }[]>`
    select (select count(*) from messages m where m.case_id = ${kase.id} and m.author_kind = 'guest' and m.id::text <> ${ctx.session.guestMessageId ?? ''})
         + (select count(*) from case_jobs cj where cj.case_id = ${kase.id}) as other`
  return Number(row.other) === 0
}

/** The offer the guest has not answered yet: the last thing that happened to this kind of change on the case. */
async function openOffer(tx: Tx, caseId: string, change: Change): Promise<Offer | null> {
  const [row] = await tx<{ kind: string; data: Offer }[]>`
    select kind, data from events
    where case_id = ${caseId} and kind in ('stay_change_offered', 'stay_change_booked', 'stay_change_refused') and data ->> 'change' = ${change}
    order by occurred_at desc, id desc limit 1`
  return row?.kind === 'stay_change_offered' ? row.data : null
}

/** Decisions in which an offer was just made: the guest has not read it, so nothing in the same decision accepts it. */
const offeredNow = new WeakSet<object>()

async function offer(ctx: ToolCtx, kase: Kase, data: Omit<Offer, 'ownCase'>, summary: string, text: string) {
  offeredNow.add(ctx.session)
  await addToTimeline(
    ctx.tx,
    { caseId: kase.id, kind: 'stay_change_offered', actor: AGENT, visibility: 'internal', summary, data: { ...data, ownCase: await onlyThisRequest(ctx, kase) } },
    ctx.stamp(),
  )
  ctx.out.changedCase(kase.id)
  await sayToGuest(ctx, text)
}

/** `until`: the new departure the guest asked for, when they named one (the Central Ops calendar shows it). */
async function refused(ctx: ToolCtx, kase: Kase, change: Change, reason: string, summary: string, text: string | null, until: string | null = null) {
  // Only a real date: the model works it out ("two more nights"), and the calendar reads it as a date.
  const asked = until && !Number.isNaN(Date.parse(`${until}T12:00:00Z`)) && new Date(`${until}T12:00:00Z`).toISOString().startsWith(until) ? until : null
  await addToTimeline(ctx.tx, { caseId: kase.id, kind: 'stay_change_refused', actor: AGENT, visibility: 'internal', summary, data: { change, reason, until: asked } }, ctx.stamp())
  ctx.out.changedCase(kase.id)
  if (text) await sayToGuest(ctx, text)
}

/** Queues an email for the dispatch worker (package 9); the same one twice is one email. */
async function queueEmail(tx: Tx, input: { to: string | null; personId?: string; caseId: string; subject: string; body: string; dedupeKey: string }) {
  if (!input.to) return
  await tx`
    insert into notifications (channel, to_address, to_person_id, case_id, subject, body, dedupe_key)
    values ('email', ${input.to}, ${input.personId ?? null}, ${input.caseId}, ${input.subject}, ${input.body}, ${input.dedupeKey})
    on conflict (dedupe_key) do nothing`
}

/** Tells the cleaning partner that a departure cleaning moved. */
async function tellCleaningPartner(ctx: ToolCtx, stay: StayCalendar, kase: Kase, moved: { from: string; to: string; why: string }) {
  if (!stay.departureClean) return
  const teamId = await teamFor(ctx.tx, stay.city, 'cleaning_partner')
  const [team] = await ctx.tx<{ email: string | null }[]>`
    select (select c ->> 'value' from jsonb_array_elements(doc -> 'contacts') c where c ->> 'type' = 'email' limit 1) as email from people where id = ${teamId}`
  const who = stay.departureClean.assignees.length ? ` Assigned: ${stay.departureClean.assignees.join(', ')}.` : ''
  await queueEmail(ctx.tx, {
    to: team?.email ?? null,
    personId: teamId,
    caseId: kase.id,
    subject: `Departure clean moved · ${stay.unitName}`,
    body: `The departure clean of ${stay.unitName} moves from ${moved.from} to ${moved.to}: ${moved.why}.${who}`,
    dedupeKey: `clean:${stay.departureClean.jobId}:${moved.to}`,
  })
}

/** What a booked change writes besides the stay itself: the timeline, the guest's request status, the payment and the case. */
async function booked(
  ctx: ToolCtx,
  stay: StayCalendar,
  kase: Kase,
  input: { change: Change; data: Record<string, unknown>; summary: string; guestLine: string; pay: { what: string; amount: number }; ownCase: boolean; text: string },
) {
  await addToTimeline(ctx.tx, { caseId: kase.id, kind: 'stay_change_booked', actor: AGENT, visibility: 'internal', summary: input.summary, data: { change: input.change, ...input.data } }, ctx.stamp())
  await addToTimeline(ctx.tx, { caseId: kase.id, kind: 'stay_change_booked', actor: AGENT, visibility: 'guest', guestLine: input.guestLine }, ctx.stamp())
  await queueEmail(ctx.tx, {
    to: stay.guestEmail,
    caseId: kase.id,
    subject: `Payment link: ${input.pay.what} · ${stay.unitName}`,
    body: `${input.pay.what} for ${stay.unitName}: ${money(input.pay.amount, stay.currency)}. It is on your booking and is paid with the payment link in this email.`,
    dedupeKey: `reservation:${stay.reservationId}:${input.change}:${String(input.data.until)}`,
  })
  ctx.out.changedCase(kase.id)
  await sayToGuest(ctx, input.text)
  if (input.ownCase) await requestDone(ctx, `Done at once: ${input.summary}`)
}

const lateCheckOut = tool({
  name: 'lateCheckOut',
  description:
    'The guest wants to check out later on their departure day. Checks the unit\'s calendar and the cleaning plan in code, tells the guest the latest possible time and the price, and books it once they accept. Call it with the time the guest named (until, 24h "HH:MM") or with nothing when they named none; when the guest says yes to the offer, call it again with accept: true. A booked late check-out moves the cleaning and the door codes with it. The guest is told the result, so do not reply about it yourself, and do not hand it to a person or open a job.',
  parameters: z.object({
    until: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .optional()
      .describe('The check-out time the guest asks for, 24h HH:MM'),
    accept: z.boolean().optional().describe('true only when the guest\'s message says yes to the late check-out offer made before'),
  }),
  whileColleagueHolds: 'suggest',
  async run(ctx, args) {
    const stay = await guestStay(ctx, 'lateCheckOut')
    const kase = stay && (await ensureCase(ctx, { title: `Late check-out · ${stay.unitName}`, guestTitle: 'Late check-out', urgency: 'low' }))
    if (!stay || !kase) return
    const open = offeredNow.has(ctx.session) ? null : await openOffer(ctx.tx, kase.id, 'late_check_out')
    const accepted = args.accept === true && open !== null && (args.until === undefined || args.until === open.until)
    const decision = decideLateCheckOut({
      requester: ctx.event.actor,
      stay,
      alreadyBooked: stay.lateCheckOutUntil !== null,
      // Only a guest arriving that same day limits the time; a later one does not.
      nextCheckInTime: stay.nextArrival?.date === stay.departureDate ? stay.nextArrival.checkInTime : null,
      until: accepted && open ? open.until : (args.until ?? null),
      now: ctx.session.now,
    })
    const date = day(stay.departureDate)

    if (decision.do === 'refuse') {
      const text =
        decision.reason === 'already_booked'
          ? `Your late check-out is already booked: you can stay until ${stay.lateCheckOutUntil!} on ${date}.`
          : decision.reason === 'no_room'
            ? `A later check-out is not possible on ${date}: the next guest arrives that day and the apartment has to be cleaned in between. Check-out stays at ${stay.checkOutTime}.`
            : decision.reason === 'stay_over'
              ? 'Your check-out time has already passed, so I cannot move it any more.'
              : null
      const why = decision.reason in WHO_TEXT ? WHO_TEXT[decision.reason as WhoRefusal] : decision.reason === 'no_room' ? 'the next guest arrives too early' : 'it is already booked'
      return refused(ctx, kase, 'late_check_out', decision.reason, `Late check-out not booked: ${why}`, text)
    }

    const price = money(decision.priceEur, stay.currency)
    const perHour = `${money(LATE_CHECK_OUT_EUR_PER_HOUR, stay.currency)} per started hour`
    if (decision.do === 'offer') {
      const limit = decision.nextGuestArrives ? 'the next guest arrives that afternoon' : 'that is the latest we offer'
      const lead =
        decision.because === 'asked_too_late'
          ? `${args.until!} is too late on ${date}: ${limit}. The latest I can do is ${decision.until}.`
          : `Yes, you can check out as late as ${decision.until} on ${date} instead of ${stay.checkOutTime}.`
      return offer(
        ctx,
        kase,
        { change: 'late_check_out', until: decision.until, priceEur: decision.priceEur },
        `Offered a late check-out until ${decision.until} for ${price}`,
        `${lead} It costs ${price} (${perHour}), paid by payment link. Shall I book it until ${decision.until}?`,
      )
    }

    // The guest books only what they were offered: the time and the price they read.
    if (!accepted || !open || open.priceEur !== decision.priceEur) {
      return offer(
        ctx,
        kase,
        { change: 'late_check_out', until: decision.until, priceEur: decision.priceEur },
        `Offered a late check-out until ${decision.until} for ${price}`,
        `Yes, ${decision.until} on ${date} works. It costs ${price} (${perHour}), paid by payment link. Shall I book it?`,
      )
    }

    const by = minutes(decision.until) - minutes(stay.checkOutTime)
    const cleanTime = stay.departureClean ? shifted(stay.departureClean.time, by) : null
    await writeStayChange(ctx.tx, stay, {
      departureDate: stay.departureDate,
      checkOutTime: decision.until,
      cleanTime,
      extra: {
        name: LATE_CHECK_OUT_EXTRA,
        until: decision.until,
        standardCheckOutTime: stay.checkOutTime,
        amount: decision.priceEur,
        currency: stay.currency,
        status: 'unpaid',
        addedAt: ctx.session.now.toISOString(),
        addedBy: 'agent',
      },
    })
    if (cleanTime) {
      await tellCleaningPartner(ctx, stay, kase, {
        from: `${stay.departureDate} ${stay.departureClean!.time}`,
        to: `${stay.departureDate} ${cleanTime}`,
        why: `the guest checks out at ${decision.until} (late check-out)`,
      })
    }
    const cleaning = cleanTime ? ` Cleaning moved ${stay.departureClean!.time} → ${cleanTime}.` : ' No departure cleaning in the plan to move.'
    await booked(ctx, stay, kase, {
      change: 'late_check_out',
      data: { until: decision.until, from: stay.checkOutTime, hours: decision.hours, priceEur: decision.priceEur, cleanTime },
      summary: `Late check-out booked: ${stay.checkOutTime} → ${decision.until} on ${stay.departureDate}, ${price}.${cleaning} Door codes valid until ${decision.until}.`,
      guestLine: `Late check-out booked: until ${decision.until} on ${date}.`,
      pay: { what: `Late check-out until ${decision.until} on ${date}`, amount: decision.priceEur },
      ownCase: open.ownCase,
      text: `Done. Your check-out on ${date} is now ${decision.until}. The cleaning is moved and your door code works until then. You pay the ${price} with a payment link we send to your email.`,
    })
  },
})

const extendStay = tool({
  name: 'extendStay',
  description:
    'The guest wants to stay longer. Checks in code whether the apartment is free, tells the guest until when it is free and what a night costs, and books the nights once they accept. When the next guest is in the way, it offers the nights asked in another free apartment instead (same building first), and books it there once they accept. Call it with the new departure date the guest named (until, "YYYY-MM-DD"; work it out from "two more nights" with the stay\'s departureDate) or with nothing when they named none; when the guest says yes to the offer, call it again with accept: true. Booked nights move the departure cleaning and the door codes with them. The guest is told the result, so do not reply about it yourself, and do not hand it to a person or open a job.',
  parameters: z.object({
    until: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
      .describe('The new departure date the guest asks for, YYYY-MM-DD'),
    accept: z.boolean().optional().describe('true only when the guest\'s message says yes to the extension offer made before'),
  }),
  whileColleagueHolds: 'suggest',
  async run(ctx, args) {
    const stay = await guestStay(ctx, 'extendStay')
    const kase = stay && (await ensureCase(ctx, { title: `Stay extension · ${stay.unitName}`, guestTitle: 'Staying longer', urgency: 'low' }))
    if (!stay || !kase) return
    const open = offeredNow.has(ctx.session) ? null : await openOffer(ctx.tx, kase.id, 'extension')
    const accepted = args.accept === true && open !== null && open.until !== null && (args.until === undefined || args.until === open.until)
    const decision = decideExtension({
      requester: ctx.event.actor,
      stay,
      nextArrivalDate: stay.nextArrival?.date ?? null,
      until: accepted && open ? open.until : (args.until ?? null),
      now: ctx.session.now,
    })
    const firstName = stay.guestName.split(/\s+/)[0]

    // Yes to nights in another apartment: booked there, by hand. Only for this stay's guest, before they check out.
    const whoRefused = decision.do === 'refuse' && decision.reason !== 'unit_taken'
    if (accepted && open?.unitId && !whoRefused) return bookElsewhere(ctx, stay, kase, open)

    // The next guest is in the way: the nights asked, in another apartment (HOW_WE_WORK 3).
    const away = extensionElsewhere({ decision, stay, until: args.until ?? null })
    const offeredAway = away ? await offerElsewhere(ctx, stay, kase, decision, away) : false
    if (offeredAway) return
    const noneFree = away ? ` I also looked for another of our apartments from ${day(away.from)} to ${day(away.to)}, but none is free for those nights.` : ''

    if (decision.do === 'refuse') {
      const text =
        decision.reason === 'unit_taken'
          ? away
            ? `I am sorry, ${stay.unitName} is booked from ${day(stay.departureDate)}, the day you leave.${noneFree} A shorter extension may work: tell me another date and I check again.`
            : `I am sorry, ${stay.unitName} is booked from ${day(stay.departureDate)}, the day you leave, so I cannot add nights there. Until which day would you like to stay? Then I look for another of our apartments for those nights.`
          : decision.reason === 'stay_over'
            ? 'Your stay has already ended, so I cannot add nights to it.'
            : null
      const why = decision.reason === 'unit_taken' ? `the next guest arrives on ${stay.departureDate}` : WHO_TEXT[decision.reason]
      return refused(ctx, kase, 'extension', decision.reason, `Stay not extended: ${why}`, text, args.until ?? null)
    }

    if (decision.do === 'hand_over') {
      const why =
        decision.reason === 'no_rate'
          ? 'the booking names no price per night'
          : `the stay would get longer than the agent may book (${LONG_STAY_NIGHTS} nights, or the unit's longest stay): a long stay needs a contract addendum`
      await refused(ctx, kase, 'extension', decision.reason, `Stay not extended by the agent: ${why}`, null, args.until ?? null)
      await sayToGuest(ctx, 'A stay this long needs a colleague to set it up with you. I am passing your request on, and they will write to you here.')
      return handCaseToPerson(ctx, {
        reason: 'rule',
        note: `${stay.guestName} (${stay.unitName}, ${stay.arrivalDate} to ${stay.departureDate}) asks to stay longer${args.until ? ` until ${args.until}` : ''}. Not booked by the agent: ${why}. Next guest in the unit: ${stay.nextArrival?.date ?? 'none booked'}.`,
        draft: `Hi ${firstName}, this is the Arbio guest team. I am looking at your longer stay now.`,
      })
    }

    const perNight = `${money(stay.nightlyRate!, stay.currency)} per night`
    if (decision.do === 'offer') {
      const limit = decision.nextGuestArrives ? 'the next guest arrives that day' : 'longer stays are set up by a colleague'
      const lead =
        decision.because === 'asked_too_long'
          ? `${stay.unitName} is not free until ${day(args.until!)}: ${limit}. You can stay until ${day(decision.freeUntil)} at the latest, ${plural(decision.nights, 'more night')}.${noneFree}`
          : `Yes, ${stay.unitName} is free after your stay: you can stay until ${day(decision.freeUntil)} at the latest, ${plural(decision.nights, 'more night')}.`
      return offer(
        ctx,
        kase,
        { change: 'extension', until: null, priceEur: null },
        `Told the guest the unit is free until ${decision.freeUntil} at ${perNight}`,
        `${lead} Each extra night costs ${perNight}, paid by payment link. Until which day would you like to stay?`,
      )
    }

    const price = money(decision.priceEur, stay.currency)
    // The guest books only what they were offered: the date and the price they read.
    if (!accepted || !open || open.priceEur !== decision.priceEur) {
      return offer(
        ctx,
        kase,
        { change: 'extension', until: decision.until, priceEur: decision.priceEur },
        `Offered ${plural(decision.nights, 'more night')} until ${decision.until} for ${price}`,
        `Yes, ${stay.unitName} is free. ${plural(decision.nights, 'more night')} until ${day(decision.until)} ${decision.nights === 1 ? 'costs' : 'cost'} ${price} (${perNight}), paid by payment link. Shall I book it?`,
      )
    }

    // A late check-out was bought for the old last day: a person decides what becomes of it.
    if (stay.lateCheckOutUntil !== null) {
      await refused(ctx, kase, 'extension', 'late_check_out_booked', 'Stay not extended by the agent: a late check-out is booked for the old departure day', null)
      await sayToGuest(ctx, 'You already have a late check-out booked for your last day, so a colleague will set up the extra nights with you and sort that out. They will write to you here.')
      return handCaseToPerson(ctx, {
        reason: 'rule',
        note: `${stay.guestName} (${stay.unitName}) accepted ${plural(decision.nights, 'more night')} until ${decision.until} for ${price}. Not booked by the agent: a late check-out until ${stay.lateCheckOutUntil} is booked for ${stay.departureDate}. The unit is free.`,
        draft: `Hi ${firstName}, this is the Arbio guest team. I am adding your extra nights now.`,
      })
    }

    await writeStayChange(ctx.tx, stay, {
      departureDate: decision.until,
      checkOutTime: stay.checkOutTime,
      cleanTime: stay.departureClean?.time ?? null,
      extra: {
        name: 'Extension',
        nights: decision.nights,
        from: stay.departureDate,
        until: decision.until,
        amount: decision.priceEur,
        currency: stay.currency,
        status: 'unpaid',
        addedAt: ctx.session.now.toISOString(),
        addedBy: 'agent',
      },
    })
    if (stay.departureClean) {
      await tellCleaningPartner(ctx, stay, kase, {
        from: `${stay.departureDate} ${stay.departureClean.time}`,
        to: `${decision.until} ${stay.departureClean.time}`,
        why: `the guest stays ${plural(decision.nights, 'more night')}, until ${decision.until}`,
      })
    }
    const cleaning = stay.departureClean ? ` Departure cleaning moved ${stay.departureDate} → ${decision.until}.` : ' No departure cleaning in the plan to move.'
    await booked(ctx, stay, kase, {
      change: 'extension',
      data: { until: decision.until, from: stay.departureDate, nights: decision.nights, priceEur: decision.priceEur },
      summary: `Stay extended: departure ${stay.departureDate} → ${decision.until} (${plural(decision.nights, 'night')}), ${price}.${cleaning} Door codes valid until the new check-out.`,
      guestLine: `Stay extended: you now leave on ${day(decision.until)}.`,
      pay: { what: `${plural(decision.nights, 'more night')} until ${day(decision.until)}`, amount: decision.priceEur },
      ownCase: open.ownCase,
      text: `Done. You now stay until ${day(decision.until)}, check-out at ${stay.checkOutTime}. The cleaning is moved and your door code works until then. You pay the ${price} with a payment link we send to your email.`,
    })
  },
})

/**
 * The best free apartment for the nights, in Arbio's order for a move
 * (HOW_WE_WORK 10: same building first, then nearby, then the city; enough
 * room for the guests, never a building with an open problem).
 */
async function bestFlatFor(ctx: ToolCtx, stay: StayCalendar, away: Elsewhere) {
  const moving = await loadMoveStay(ctx.tx, stay.reservationId)
  if (!moving) return null
  // All the nights asked if one apartment has them; else the longest stretch one has, from the day the guest leaves.
  for (let to = away.to; to > away.from; to = addDays(to, -1)) {
    const [flat] = rankFlats(moving, await freeFlats(ctx.tx, moving, { from: away.from, to }))
    if (!flat) continue
    const nights = Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${away.from}T12:00:00Z`)) / 86_400_000)
    const nightly = away.priceEur / away.nights
    return {
      flat,
      downgrade: downgradeOf(moving, flat),
      sameBuilding: flat.buildingId !== null && flat.buildingId === moving.buildingId,
      nights: { ...away, to, nights, priceEur: Math.round(nights * nightly * 100) / 100 },
    }
  }
  return null
}

/**
 * Offers the nights in another apartment: one option, the price, any
 * downgrade said plainly, and when the guest moves. Answers false when no
 * apartment is free for those nights (the unit's own answer stands).
 */
async function offerElsewhere(ctx: ToolCtx, stay: StayCalendar, kase: Kase, decision: ExtensionDecision, asked: Elsewhere): Promise<boolean> {
  let away = asked
  const best = await bestFlatFor(ctx, stay, asked)
  if (!best) {
    await addToTimeline(ctx.tx, { caseId: kase.id, kind: 'stay_change_refused', actor: AGENT, visibility: 'internal', summary: `No other apartment free from ${away.from} to ${away.to}`, data: { change: 'extension', reason: 'none_free_elsewhere', until: away.to } }, ctx.stamp())
    return false
  }
  const { flat, downgrade, sameBuilding } = best
  const all = best.nights.to === away.to
  away = best.nights
  const price = money(away.priceEur, stay.currency)
  const perNight = `${money(stay.nightlyRate!, stay.currency)} per night`
  const lead =
    decision.do === 'offer'
      ? `${stay.unitName} is free only until ${day(decision.freeUntil)}: the next guest arrives that day.`
      : `${stay.unitName} is booked from ${day(stay.departureDate)}, the day you leave.`
  const where = `${flat.unitName}${sameBuilding ? ', in the same building,' : ''} is free`
  const stayHere = decision.do === 'offer' ? ` Or you stay here until ${day(decision.freeUntil)}.` : ''
  await offer(
    ctx,
    kase,
    { change: 'extension', until: away.to, priceEur: away.priceEur, unitId: flat.unitId, unitName: flat.unitName, from: away.from },
    `Offered ${plural(away.nights, 'night')} in ${flat.unitName} (${away.from} to ${away.to}) for ${price}: ${stay.unitName} is taken`,
    `${lead} ${all ? `For all ${plural(away.nights, 'night')} until ${day(away.to)}, ${where}` : `No apartment of ours is free for all the nights you asked; ${where} for ${plural(away.nights, 'night')}, until ${day(away.to)}`}${downgrade ? ` (${downgrade})` : ''}: ${price} (${perNight}), paid by payment link. You would move there on ${day(away.from)}, the day you leave ${stay.unitName}. Shall I book it?${stayHere}`,
  )
  return true
}

/**
 * The guest said yes to nights in another apartment: a new booking by hand
 * (HOW_WE_WORK 3), right after this stay, at the same price per night, if the
 * apartment is still free. The booking's payment (and invoice, for a company)
 * reaches FinOps by itself; the cleaning partner and Central Ops are emailed
 * (the new departure cleaning, the check-in details for a booking made by
 * hand); the guest's own stay and its cleaning stay as they are.
 */
async function bookElsewhere(ctx: ToolCtx, stay: StayCalendar, kase: Kase, open: Offer) {
  const unitId = open.unitId!
  const from = open.from ?? stay.departureDate
  const until = open.until!
  // One change to a flat's nights at a time (the same lock as a move).
  await ctx.tx`select pg_advisory_xact_lock(hashtext(${'flat:' + unitId}))`
  const moving = await loadMoveStay(ctx.tx, stay.reservationId)
  const stillFree = moving ? (await freeFlats(ctx.tx, moving, { from, to: until })).some((f) => f.unitId === unitId) : false
  if (!stillFree) {
    return refused(
      ctx,
      kase,
      'extension',
      'flat_gone',
      `Not booked: ${open.unitName ?? unitId} was booked meanwhile for ${from} to ${until}`,
      `I am sorry: ${open.unitName ?? 'that apartment'} was booked meanwhile, so nothing was changed. Tell me if I should look again.`,
      until,
    )
  }
  const nights = Math.round((Date.parse(`${until}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000)
  const priceEur = open.priceEur!
  const [made] = await ctx.tx<{ id: string; code: string; unit_name: string }[]>`
    with ids as (select 'rsv-' || substr(md5(${stay.reservationId}::text || ':' || ${unitId}::text || ':' || ${from}::text || ':' || ${until}::text), 1, 12) as id)
    insert into reservations (resource_id, unit_resource_id, external_id, channel_name, channel_reservation_id, lifecycle_state, payment_state,
                              arrival_date, departure_date, guest_full_name, guest_last_name, doc)
    select ids.id, ${unitId}::text, 'ext-' || ids.id, 'direct', 'DIR-' || upper(substr(ids.id, 5, 6)), 'confirmed', 'awaiting_charge',
           ${from}::date, ${until}::date, r.guest_full_name, r.guest_last_name,
           r.doc || jsonb_build_object(
             'resourceId', ids.id, 'unitResourceId', ${unitId}::text, 'listingName', u.name, 'arrivalDate', ${from}::text, 'departureDate', ${until}::text,
             'channelName', 'direct', 'externalId', 'ext-' || ids.id, 'channelReservationId', 'DIR-' || upper(substr(ids.id, 5, 6)),
             'lifecycleState', 'confirmed', 'paymentState', 'awaiting_charge', 'isCurrent', true, 'totalPrice', ${priceEur}::numeric, 'totalPaid', 0,
             'pricing', coalesce(r.doc -> 'pricing', '{}'::jsonb) || jsonb_build_object('accommodation', ${priceEur}::numeric, 'nightlyRate', ${stay.nightlyRate}::numeric, 'extras', '[]'::jsonb, 'cleaningFee', 0),
             'operationalData', coalesce(r.doc -> 'operationalData', '{}'::jsonb) || jsonb_build_object('guestNotes', 'Extension of ' || r.resource_id || ' in another apartment, booked by Erio'))
    from reservations r, ids, units u
    where r.resource_id = ${stay.reservationId}::text and u.resource_id = ${unitId}::text
    on conflict (resource_id) do nothing
    returning resource_id as id, channel_reservation_id as code, (select name from units where resource_id = ${unitId}::text) as unit_name`
  if (!made) return note(ctx, 'agent_tool_refused', 'Extension elsewhere already booked', { call: 'extendStay', unitId, until })

  const caseStay = ctx.session.stay
  if (caseStay) {
    const body = `Booked by hand, as an extension of ${stay.reservationId}: ${made.unit_name}, ${from} to ${until} (${plural(nights, 'night')}), booking ${made.code}.`
    await emailFor(ctx, { stay: caseStay, caseId: kase.id, to: 'cleaning_partner', subject: `New booking ${made.code}: departure clean ${made.unit_name} on ${until}`, body: `${body}\nPlease plan the departure cleaning of ${made.unit_name} on ${until}. The departure cleaning of ${stay.unitName} on ${from} stays.` })
    await emailFor(ctx, { stay: caseStay, caseId: kase.id, to: 'central_ops', subject: `Booking made by hand: ${made.code} · ${made.unit_name}`, body: `${body}\nA booking made by hand gets no automatic messages: please send the check-in details of ${made.unit_name} before ${from}, and check the cleanings of both flats.` })
  }
  const price = money(priceEur, stay.currency)
  await booked(ctx, stay, kase, {
    change: 'extension',
    data: { until, from, nights, priceEur, unitId, reservationId: made.id },
    summary: `Extension booked in ${made.unit_name}: ${from} to ${until} (${plural(nights, 'night')}), ${price}, booking ${made.id} (${made.code}). Cleaning partner and Central Ops emailed.`,
    guestLine: `Stay extended in ${made.unit_name}: you move there on ${day(from)} and leave on ${day(until)}.`,
    pay: { what: `${plural(nights, 'night')} in ${made.unit_name} until ${day(until)}`, amount: priceEur },
    ownCase: open.ownCase,
    text: `Done. From ${day(from)} you stay in ${made.unit_name} until ${day(until)}; your booking there is ${made.code}. You check out of ${stay.unitName} as planned and get the check-in details for ${made.unit_name} before you move. You pay the ${price} with a payment link we send to your email.`,
  })
}

/** The stay-change tools for createCasework({ tools }). */
export function stayChangeTools(): Tool[] {
  return [lateCheckOut, extendStay]
}
