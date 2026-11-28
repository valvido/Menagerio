// The agent's tools for changing a stay without a person: check out later,
// stay longer. Each checks the rules in code against the unit's calendar,
// tells the guest what is possible and what it costs, and books only what the
// guest accepted. A booked change moves the cleaning and the door codes with it.
import { z } from 'zod'
import { addToTimeline, ensureCase, handCaseToPerson, note, requestDone, sayToGuest, teamFor, tool, type ActorRow, type Tool, type ToolCtx } from '../../casework/index.ts'
import type { Tx } from '../../postgres/index.ts'
import {
  decideExtension,
  decideLateCheckOut,
  LATE_CHECK_OUT_EUR_PER_HOUR,
  LONG_STAY_NIGHTS,
  type WhoRefusal,
} from './rules.ts'
import { LATE_CHECK_OUT_EXTRA, loadStayCalendar, lockUnitCalendar, writeStayChange, type StayCalendar } from './stay-calendar.ts'

const AGENT: ActorRow = { kind: 'agent' }

type Change = 'late_check_out' | 'extension'
type Offer = { change: Change; until: string | null; priceEur: number | null; ownCase: boolean }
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
    'The guest wants to stay longer in the same apartment. Checks in code whether the apartment is free, tells the guest until when it is free and what a night costs, and books the nights once they accept. Call it with the new departure date the guest named (until, "YYYY-MM-DD"; work it out from "two more nights" with the stay\'s departureDate) or with nothing when they named none; when the guest says yes to the offer, call it again with accept: true. Booked nights move the departure cleaning and the door codes with them. The guest is told the result, so do not reply about it yourself, and do not hand it to a person or open a job.',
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

    if (decision.do === 'refuse') {
      const text =
        decision.reason === 'unit_taken'
          ? `I am sorry, ${stay.unitName} is booked from ${day(stay.departureDate)}, the day you leave, so I cannot add nights there. If you like, I can ask a colleague to look for another apartment for you.`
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
          ? `${stay.unitName} is not free until ${day(args.until!)}: ${limit}. You can stay until ${day(decision.freeUntil)} at the latest, ${plural(decision.nights, 'more night')}.`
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

/** The stay-change tools for createCasework({ tools }). */
export function stayChangeTools(): Tool[] {
  return [lateCheckOut, extendStay]
}
