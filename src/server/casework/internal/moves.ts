// Moves: another place for the guest to stay (S01 13:30 "book us a hotel for
// tonight", 17:10 "move to another apartment or money back"), under the move
// rules in src/domain/moves and data/HOW_WE_WORK.md §10.
//
//   findAnotherPlace   the agent's tool: a move job for Central Ops with the
//                      options prepared in code (a free flat, same building
//                      first; a hotel up to the cap; a refund of the nights)
//   chosen             Central Ops chose an option: it becomes the guest's one
//                      offer, and the job waits for the guest
//   guestAnswered      the guest's yes or no: carry it out (a refund goes to
//                      Guest Experience), or Central Ops chooses again
//   expireOffers       no answer in time is not a yes: nothing changes, and a
//                      person in Guest Communication takes the case
import { z } from 'zod'
import type { JobState, JobStatus } from '../../../domain/jobs/index.ts'
import {
  afterAnswer,
  answerBy,
  EXPIRED_LINE,
  mayAnswer,
  mayOffer,
  moveRequestReply,
  nightCount,
  nightsToCover,
  prepareMoveOptions,
  type FreeFlat,
  type MoveStay,
  type Nights,
  type OfferKind,
  type OfferStatus,
} from '../../../domain/moves/index.ts'
import { berlinDate } from '../../../domain/time/index.ts'
import type { Tx } from '../../postgres/index.ts'
import { NOT_CURRENT_STATES } from '../../sessions/index.ts'
import { wakeAgent } from './agent.ts'
import { AGENT, actorRow, type Ctx, type EventOf } from './context.ts'
import { createJob, lockJob, openCasesOf, refreshCase } from './jobs.ts'
import { requestMoney } from './money.ts'
import { refuse } from './outcome.ts'
import { teamFor } from './stay.ts'
import { insertEvent, lockCase, lockReservation, type CaseRow } from './store.ts'
import { tool } from './tool.ts'
import { ensureCase, note, sayToGuest } from './tools.ts'

export type StayRow = MoveStay & { guestName: string; cityPms: string }

export async function loadMoveStay(tx: Tx, reservationId: string): Promise<StayRow | null> {
  const [row] = await tx<StayRow[]>`
    select r.unit_resource_id as "unitId", u.name as "unitName", r.guest_full_name as "guestName",
           b.resource_id as "buildingId", p.resource_id as "propertyId", split_part(u.parent_pms_id, '.', 1) as "cityPms",
           coalesce((r.doc -> 'guest' -> 'composition' ->> 'numberOfGuests')::int, 1) as guests,
           coalesce((u.doc ->> 'bedrooms')::int, 0) as bedrooms,
           coalesce((r.doc -> 'pricing' ->> 'nightlyRate')::numeric, 0)::float8 as "nightlyRate",
           coalesce((r.doc ->> 'totalPaid')::numeric, 0)::float8 as "totalPaid",
           r.departure_date::text as "departureDate"
    from reservations r
    join units u on u.resource_id = r.unit_resource_id
    left join properties b on b.pms_id = u.parent_pms_id
    left join properties p on p.pms_id = split_part(u.parent_pms_id, '.', 1) || '.' || split_part(u.parent_pms_id, '.', 2)
    where r.resource_id = ${reservationId}`
  return row ?? null
}

/**
 * The flats in the stay's city with no booking on any of the nights and not
 * held by an offer another guest has or accepted. Whether each fits, and in
 * which order, is the move rules' call (rankFlats).
 */
export async function freeFlats(tx: Tx, stay: StayRow, nights: Nights): Promise<FreeFlat[]> {
  return tx<FreeFlat[]>`
    select u.resource_id as "unitId", u.name as "unitName", b.resource_id as "buildingId", p.resource_id as "propertyId",
           coalesce((u.doc ->> 'maxOccupancy')::int, 0) as "maxOccupancy", coalesce((u.doc ->> 'bedrooms')::int, 0) as bedrooms,
           exists (select 1 from jobs j where j.scope = 'multi_unit' and j.status not in ('done', 'cancelled') and j.property_resource_id in (b.resource_id, p.resource_id)) as "buildingProblem"
    from units u
    left join properties b on b.pms_id = u.parent_pms_id
    left join properties p on p.pms_id = split_part(u.parent_pms_id, '.', 1) || '.' || split_part(u.parent_pms_id, '.', 2)
    where split_part(u.parent_pms_id, '.', 1) = ${stay.cityPms} and u.resource_id <> ${stay.unitId}
      and not exists (
        select 1 from reservations r where r.unit_resource_id = u.resource_id
          and r.lifecycle_state <> all(${NOT_CURRENT_STATES as unknown as string[]})
          and r.arrival_date < ${nights.to}::date and r.departure_date > ${nights.from}::date)
      and not exists (
        select 1 from offers o where o.unit_resource_id = u.resource_id and o.status in ('open', 'accepted')
          and o.nights_from < ${nights.to}::date and o.nights_to > ${nights.from}::date)
    order by u.name`
}

const firstName = (name: string) => name.split(/\s+/)[0]

const findArgs = z.object({
  tonightOnly: z.boolean().describe('true when the guest asks only for tonight (e.g. "a hotel for tonight"); false for the rest of the stay'),
  why: z.string().trim().min(1).max(500).describe('Why the guest needs another place, in a few words, e.g. "no heating, child has a cold"'),
})

/**
 * The agent's tool. The options are prepared here, in code, never by the
 * model; Central Ops chooses one, and the guest says yes or no to it.
 */
export const findAnotherPlace = tool({
  name: 'findAnotherPlace',
  description:
    'The guest asks for a hotel, to move to another apartment, or for money back because they cannot stay. Opens a decision for Central Ops with options prepared in code (a free flat in the same building first, a hotel up to a price cap, cancelling the nights with a refund) and tells the guest what happens next, so do not reply about it yourself. Never promise a flat, a hotel or an amount.',
  parameters: findArgs,
  whileColleagueHolds: 'suggest',
  async run(ctx, args) {
    const { session } = ctx
    if (session.trigger.kind !== 'guest_message' || !session.stay) {
      return note(ctx, 'agent_tool_refused', 'Refused findAnotherPlace: only when the guest asks', { call: 'findAnotherPlace' })
    }
    if (session.mode === 'draft') return note(ctx, 'agent_suggested', 'Agent suggests: findAnotherPlace', { call: 'findAnotherPlace', args })
    const stay = await loadMoveStay(ctx.tx, session.stay.reservationId)
    const kase = await ensureCase(ctx, { title: 'Guest asks for another place to stay', guestTitle: 'Another place to stay', urgency: 'high' })
    if (!stay || !kase) return
    const today = berlinDate(session.now)

    // A move job Central Ops has not decided yet takes the new request; otherwise the nights not covered yet get a new one.
    const [candidate] = await ctx.tx<{ id: string }[]>`
      select j.id from case_jobs cj join jobs j on j.id = cj.job_id
      where cj.case_id = ${kase.id} and j.kind = 'move' and j.status = 'waiting' and j.waiting_for = 'decision'
      order by j.created_at desc limit 1`
    // Locked, and checked again: Central Ops may have chosen meanwhile.
    const locked = candidate ? await lockJob(ctx.tx, candidate.id) : undefined
    const pending =
      locked && locked.status === 'waiting' && locked.waitingFor === 'decision' ? { id: locked.id, options: locked.decisionOptions ?? [] } : undefined
    // Over every case of the stay, resolved ones too: nights a hotel, a flat or a refund on another case already covers are not prepared again.
    const [covered] = await ctx.tx<{ until: string | null }[]>`
      select max(o.nights_to)::text as until from offers o join cases c on c.id = o.case_id
      where c.reservation_resource_id = ${session.stay.reservationId} and o.status in ('open', 'accepted')
        and (${pending?.id ?? null}::text is null or o.job_id <> ${pending?.id ?? null})`
    // An undecided job keeps the nights it started from; otherwise start after what an offer already covers.
    const pendingFrom = pending?.options.find((o) => o.offer)?.offer?.from ?? null
    const nights = nightsToCover({ today, departureDate: stay.departureDate, coveredUntil: pending ? pendingFrom : covered.until, tonightOnly: args.tonightOnly })
    if (!nights) {
      return sayToGuest(ctx, `Your nights until you leave are already covered by the option on your request, ${firstName(stay.guestName)}. Please answer it there.`)
    }
    // Refunds already accepted on this stay count against what the guest paid.
    const [refunded] = await ctx.tx<{ eur: number }[]>`
      select coalesce(sum(o.amount_eur), 0)::float8 as eur from offers o join cases c on c.id = o.case_id
      where c.reservation_resource_id = ${session.stay.reservationId} and o.kind = 'refund' and o.status = 'accepted'`
    const options = prepareMoveOptions({ stay, flats: await freeFlats(ctx.tx, stay, nights), nights, today, alreadyRefunded: refunded.eur })
    const tonight = nights.from === today
    const urgency = tonight ? 'high' : 'medium'
    const details = `${stay.guestName}, ${stay.guests} guest${stay.guests === 1 ? '' : 's'}, ${nightCount(nights)} night${nightCount(nights) === 1 ? '' : 's'} from ${nights.from} to ${nights.to}. Why: ${args.why}`

    let jobId: string
    if (pending) {
      await ctx.tx`update jobs set decision_options = ${ctx.tx.json(options as never)}, details = ${details} where id = ${pending.id}`
      await insertEvent(ctx.tx, { jobId: pending.id, kind: 'decision_offered', actor: AGENT, visibility: 'internal', summary: `The guest asked again; new options: ${options.map((o) => o.label).join(', or ')}`, data: { options } }, ctx.stamp())
      ctx.out.changedJob(pending.id)
      jobId = pending.id
    } else {
      jobId = await createJob(ctx, {
        draft: {
          kind: 'move',
          title: `Another place to stay · ${stay.unitName}`,
          details,
          target: { scope: 'reservation', reservationId: session.stay.reservationId },
          handedToId: await teamFor(ctx.tx, session.stay.city, 'central_ops'),
          urgency,
          decisionOptions: options,
        },
        caseIds: [kase.id],
        actor: AGENT,
        guestLine: { caseId: kase.id, text: 'We are looking for another place for you to stay.' },
        alertOnCall: false,
      })
    }
    await insertEvent(ctx.tx, { caseId: kase.id, jobId, kind: 'move_requested', actor: AGENT, visibility: 'internal', summary: `Asked Central Ops for another place to stay: ${options.map((o) => o.label).join('; ')}`, why: args.why }, ctx.stamp())
    ctx.out.changedCase(kase.id)

    await sayToGuest(ctx, moveRequestReply({ guestName: stay.guestName, nights, today, options }))
  },
})

type OfferRow = { id: string; case_id: string; job_id: string; option_id: string; kind: OfferKind; title: string; status: OfferStatus; answer_by: Date }

/** Option ids the guest already said no to, on this job. */
async function declinedOn(tx: Tx, jobId: string): Promise<string[]> {
  const rows = await tx<{ option_id: string }[]>`select option_id from offers where job_id = ${jobId} and status = 'declined'`
  return rows.map((r) => r.option_id)
}

/** The stays whose cases a job serves (a move job serves one stay). */
async function staysOf(tx: Tx, jobId: string): Promise<string[]> {
  const rows = await tx<{ id: string }[]>`
    select distinct c.reservation_resource_id as id from case_jobs cj join cases c on c.id = cj.case_id where cj.job_id = ${jobId} order by 1`
  return rows.map((r) => r.id)
}

/**
 * Before Central Ops' choice on a move job is applied: one option at a time on
 * the whole stay (a guest may have several cases), never one the guest
 * declined, never nights another option on the stay already covers.
 */
export async function checkMoveChoice(ctx: Ctx, job: JobState, optionId: string, at: Date) {
  const caseIds = await openCasesOf(ctx.tx, job.id)
  const stays = await staysOf(ctx.tx, job.id)
  // One choice per stay at a time: a choice on another case of the stay waits, then sees this one's offer.
  for (const stay of stays) await ctx.tx`select pg_advisory_xact_lock(hashtext(${'stay-offers:' + stay}))`
  const [open] = stays.length
    ? await ctx.tx`select 1 from offers o join cases c on c.id = o.case_id where c.reservation_resource_id = any(${stays}) and o.status = 'open' limit 1`
    : []
  const refusal = mayOffer({ optionId, openOfferOnCase: Boolean(open), declined: await declinedOn(ctx.tx, job.id) })
  if (refusal) refuse(refusal.code, refusal.reason)
  if (!caseIds.length) refuse('conflict', 'the guest’s case is closed')
  const offer = job.decisionOptions?.find((o) => o.id === optionId)?.offer
  if (!offer) return
  if (offer.from < berlinDate(at)) refuse('conflict', 'the first night of this option has passed; the agent prepares new options when the guest asks again')
  const [covered] = await ctx.tx`
    select 1 from offers o join cases c on c.id = o.case_id
    where c.reservation_resource_id = any(${stays}) and o.status = 'accepted'
      and o.nights_from < ${offer.to}::date and o.nights_to > ${offer.from}::date
    limit 1`
  if (covered) refuse('conflict', 'the guest already accepted an option for some of these nights; the agent prepares new options when the guest asks again')
  if (offer.kind === 'move' && offer.unitId) {
    // The flat may have been booked or offered to another guest since the options were prepared. One choice per flat at a time.
    await ctx.tx`select pg_advisory_xact_lock(hashtext(${'flat:' + offer.unitId}))`
    const [taken] = await ctx.tx`
      select 1 from reservations r where r.unit_resource_id = ${offer.unitId}
        and r.lifecycle_state <> all(${NOT_CURRENT_STATES as unknown as string[]})
        and r.arrival_date < ${offer.to}::date and r.departure_date > ${offer.from}::date
      union all
      select 1 from offers o where o.unit_resource_id = ${offer.unitId} and o.status in ('open', 'accepted')
        and o.nights_from < ${offer.to}::date and o.nights_to > ${offer.from}::date
      limit 1`
    if (taken) refuse('conflict', 'this flat is no longer free for those nights')
  }
}

/**
 * A move job was cancelled or closed: an offer the guest has not answered is
 * withdrawn, so a late yes changes nothing, and the guest is told. When the
 * job was cancelled, a move the guest accepted is withdrawn too, so the flat
 * it held is free again; a move carried out (done) keeps holding it.
 */
export async function withdrawOffers(ctx: Ctx, jobId: string, status: JobStatus) {
  const withdrawn = await ctx.tx<{ id: string; case_id: string; title: string; was: OfferStatus }[]>`
    update offers o set status = 'withdrawn', answered_at = null -- a withdrawn offer has no answer; the timeline keeps the yes
    from offers before
    where before.id = o.id and o.job_id = ${jobId}
      and (o.status = 'open' or (${status === 'cancelled'} and o.status = 'accepted' and o.kind = 'move'))
    returning o.id::text, o.case_id, o.title, before.status as was`
  for (const o of withdrawn) {
    await insertEvent(ctx.tx, { caseId: o.case_id, jobId, kind: 'offer_withdrawn', actor: AGENT, visibility: 'internal', summary: `Withdrew the offer: ${o.title}`, data: { offerId: o.id } }, ctx.stamp())
    const guestLine =
      o.was === 'open'
        ? 'The option we offered you is no longer open. A colleague will contact you if anything changes.'
        : 'The move you agreed to is cancelled. A colleague will contact you if anything changes.'
    await insertEvent(ctx.tx, { caseId: o.case_id, kind: 'offer_withdrawn', actor: AGENT, visibility: 'guest', guestLine }, ctx.stamp())
    ctx.out.changedCase(o.case_id)
  }
}

/** Central Ops chose an option on a move job: it becomes the guest's one offer, to answer by answerBy(at). */
export async function offerChosen(ctx: Ctx, job: JobState & { title: string }, optionId: string, at: Date) {
  const option = job.decisionOptions?.find((o) => o.id === optionId)
  const [caseId] = await openCasesOf(ctx.tx, job.id)
  if (!option?.offer || !caseId) return
  const o = option.offer
  const by = answerBy(at)
  const [row] = await ctx.tx<{ id: string }[]>`
    insert into offers (case_id, job_id, option_id, kind, unit_resource_id, nights_from, nights_to, amount_eur, title, details, downgrade, answer_by, created_at)
    values (${caseId}, ${job.id}, ${option.id}, ${o.kind}, ${o.unitId ?? null}, ${o.from}, ${o.to}, ${o.amountEur ?? null}, ${o.title}, ${o.details},
            ${o.downgrade ?? null}, ${by}, ${at})
    returning id::text`
  const hhmm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }).format(by)
  await insertEvent(ctx.tx, { caseId, jobId: job.id, kind: 'offer_made', actor: actorRow(ctx.event.actor), visibility: 'internal', summary: `Offered the guest: ${o.title}. Answer by ${hhmm}.`, ...(o.downgrade ? { why: `Downgrade: ${o.downgrade}` } : {}), data: { offerId: row.id, optionId: option.id } }, ctx.stamp())
  ctx.out.changedCase(caseId)
}

/** Sets Needs you with a handover note, unless a colleague already holds the conversation. */
async function toPerson(ctx: Ctx, kase: CaseRow, handoverNote: string) {
  if (kase.taken_over_by_id || kase.status === 'resolved') return
  await ctx.tx`
    update cases set status = 'needs_you', needs_you_reason = 'rule', handover_note = ${handoverNote}, resolved_at = null where id = ${kase.id}`
  await insertEvent(ctx.tx, { caseId: kase.id, kind: 'needs_you', actor: AGENT, visibility: 'internal', summary: 'Handed to a person', why: handoverNote, data: { reason: 'rule' } }, ctx.stamp())
  ctx.out.handedToPerson.push({ caseId: kase.id, reason: 'rule' })
}

/** The job back to Central Ops' decision: nothing chosen. */
const decideAgain = (tx: Tx, jobId: string) =>
  tx`update jobs set status = 'waiting', waiting_for = 'decision', decision = null, decided_by_id = null, decided_at = null where id = ${jobId}`

/** The guest says yes or no to the one offer on their request. */
export async function guestAnswered(ctx: Ctx<EventOf<'guest.answered'>>) {
  const { tx, event } = ctx
  if (event.actor.kind !== 'guest') return refuse('not_allowed', 'only the guest answers an offer')
  await lockReservation(tx, event.actor.reservationId, ctx.stamp)
  const kase = await lockCase(tx, event.caseId)
  if (!kase || kase.reservation_resource_id !== event.actor.reservationId) return refuse('not_found', `no case ${event.caseId}`)
  const [offer] = await tx<OfferRow[]>`
    select id::text, case_id, job_id, option_id, kind, title, status, answer_by from offers
    where id = ${event.offerId} and case_id = ${kase.id} for update`
  if (!offer) return refuse('not_found', 'no such offer on this request')
  const at = new Date(event.at)
  const refusal = mayAnswer({ status: offer.status, answerBy: offer.answer_by }, at)
  if (refusal) return refuse(refusal.code, refusal.reason)
  const job = await lockJob(tx, offer.job_id)
  if (!job) return refuse('not_found', 'the offer has no job')
  // Only while the job still waits for this answer: not once it was cancelled, closed or decided otherwise.
  if (job.status !== 'waiting' || job.waitingFor !== 'guest' || job.decision !== offer.option_id) return refuse('conflict', 'this option is no longer on offer')

  // A yes to a flat that was booked since it was held (a stay extended into those nights): never a new
  // double booking. The offer is withdrawn, Central Ops chooses again, and a person tells the guest.
  if (event.answer === 'yes' && offer.kind === 'move' && !(await flatStillFree(tx, offer.id, kase.reservation_resource_id))) {
    await tx`update offers set status = 'withdrawn' where id = ${offer.id}`
    await decideAgain(tx, job.id)
    await insertEvent(tx, { caseId: kase.id, jobId: job.id, kind: 'offer_withdrawn', actor: AGENT, visibility: 'internal', summary: `The guest said yes to ${offer.title}, but the flat was booked for some of those nights since. Nothing was moved; choose another option.`, data: { offerId: offer.id } }, ctx.stamp())
    await insertEvent(tx, { caseId: kase.id, kind: 'offer_withdrawn', actor: AGENT, visibility: 'guest', guestLine: FLAT_GONE_LINE }, ctx.stamp())
    await toPerson(ctx, kase, `The guest said yes to "${offer.title}", but that flat was booked meanwhile. Nothing was moved. Tell the guest; Central Ops chooses another option.`)
    ctx.out.changedCase(kase.id)
    ctx.out.changedJob(job.id)
    await refreshCase(ctx, kase.id)
    return
  }

  const result = afterAnswer({ options: job.decisionOptions ?? [], declined: await declinedOn(tx, job.id), offer: { optionId: offer.option_id, kind: offer.kind }, answer: event.answer })
  const stamp = ctx.stamp()
  await tx`update offers set status = ${event.answer === 'yes' ? 'accepted' : 'declined'}, answered_at = ${stamp} where id = ${offer.id}`
  const [stayRow] = await tx<{ name: string }[]>`select guest_full_name as name from reservations where resource_id = ${kase.reservation_resource_id}`
  const guest = stayRow?.name ?? 'The guest'

  switch (result.next) {
    case 'carry_out':
      if (result.toGuestExperience) {
        const gx = await teamFor(tx, 'Berlin', 'guest_experience') // one Guest Experience team for both cities
        await tx`update jobs set status = 'in_progress', waiting_for = null, handed_to_id = ${gx}, held_by_id = null, stage = null where id = ${job.id}`
      } else {
        await tx`update jobs set status = 'in_progress', waiting_for = null where id = ${job.id}`
        if (offer.kind === 'move') await moveBooking(ctx, kase.id, job.id, offer.id)
      }
      break
    case 'decide_again':
      await decideAgain(tx, job.id)
      break
    case 'nothing_left':
      await tx`update jobs set status = 'done', waiting_for = null, stage = case when held_by_id is null then null else 'done'::job_stage end where id = ${job.id}`
      break
  }
  const said = event.answer === 'yes' ? 'yes' : 'no'
  const next =
    result.next === 'carry_out'
      ? result.toGuestExperience
        ? 'Handed to Guest Experience to send the refund.'
        : 'Central Ops books it and marks it done.'
      : result.next === 'decide_again'
        ? 'Central Ops chooses the next option.'
        : 'Nothing left to offer: the guest stays.'
  await insertEvent(tx, { caseId: kase.id, jobId: job.id, kind: 'offer_answered', actor: { kind: 'guest' }, visibility: 'internal', summary: `${guest} said ${said} to: ${offer.title}. ${next}`, data: { offerId: offer.id, answer: event.answer } }, stamp)
  await insertEvent(tx, { caseId: kase.id, kind: 'offer_answered', actor: { kind: 'guest' }, visibility: 'guest', guestLine: result.guestLine }, ctx.stamp())
  if (result.next === 'nothing_left') {
    await toPerson(ctx, kase, `${guest} said no to every option for another place to stay (${offer.title} last). Talk to the guest about what we can do instead, e.g. compensation within the limits.`)
  }
  ctx.out.changedCase(kase.id)
  ctx.out.changedJob(job.id)
  await refreshCase(ctx, kase.id)
  wakeAgent(ctx, { trigger: { kind: 'job_update', jobTitle: job.title, guestLine: result.guestLine, allJobsDone: false }, reservationId: kase.reservation_resource_id, caseId: kase.id })
}

/**
 * A move job closed with the guest's yes to a refund (Guest Experience's
 * "Refund sent"): the refund goes to FinOps, keyed to the job, so it is paid
 * once. Nothing when the job's accepted offer is not a refund.
 */
export async function refundToFinOps(ctx: Ctx, jobId: string) {
  const [offer] = await ctx.tx<{ amount: number | null; case_id: string; reservation_resource_id: string; title: string }[]>`
    select o.amount_eur::float8 as amount, o.case_id, c.reservation_resource_id, o.title
    from offers o join cases c on c.id = o.case_id
    where o.job_id = ${jobId} and o.kind = 'refund' and o.status = 'accepted'
    order by o.answered_at desc limit 1`
  if (!offer?.amount) return
  await requestMoney(ctx, { kind: 'refund', reservationId: offer.reservation_resource_id, amountEur: offer.amount, reason: offer.title, caseId: offer.case_id, jobId }, actorRow(ctx.event.actor))
}

/**
 * The guest said yes to a move that covers their whole stay (a guest still to
 * arrive, e.g. after a double booking): the booking moves to the new flat, so
 * the calendar shows it there. A move in the middle of a stay keeps the
 * booking where it is; Central Ops books the rest by hand.
 */
async function moveBooking(ctx: Ctx, caseId: string, jobId: string, offerId: string) {
  const [offer] = await ctx.tx<{ unit: string | null }[]>`select unit_resource_id as unit from offers where id = ${offerId}::uuid and kind = 'move'`
  if (!offer?.unit) return
  // The same lock as checkMoveChoice: one change to a flat's nights at a time.
  await ctx.tx`select pg_advisory_xact_lock(hashtext(${'flat:' + offer.unit}))`
  const [moved] = await ctx.tx<{ unit_name: string }[]>`
    update reservations r set unit_resource_id = o.unit_resource_id,
           doc = r.doc || jsonb_build_object('unitResourceId', o.unit_resource_id, 'listingName', u.name)
    from offers o join units u on u.resource_id = o.unit_resource_id
    where o.id = ${offerId}::uuid
      and r.resource_id = (select reservation_resource_id from cases where id = o.case_id)
      and o.nights_from <= r.arrival_date and o.nights_to = r.departure_date
      -- Never into a flat booked since it was held (a stay extended into those nights): that would be a new double booking.
      and not exists (
        select 1 from reservations other where other.unit_resource_id = o.unit_resource_id and other.resource_id <> r.resource_id
          and other.lifecycle_state <> all(${NOT_CURRENT_STATES as unknown as string[]})
          and other.arrival_date < r.departure_date and other.departure_date > r.arrival_date)
    returning u.name as unit_name`
  if (moved) {
    await insertEvent(ctx.tx, { caseId, jobId, kind: 'booking_moved', actor: AGENT, visibility: 'internal', summary: `Moved the booking to ${moved.unit_name}. Send the new check-in details and set the cleanings of both flats.` }, ctx.stamp())
  }
}

/** Said to the guest who says yes to a flat that was booked meanwhile. */
const FLAT_GONE_LINE = 'We are sorry: that apartment is no longer free for your dates, so nothing was changed. We will come back to you with another option.'

/** Is the offer's flat still free of other bookings for its nights? Locks the flat, as checkMoveChoice does. */
async function flatStillFree(tx: Tx, offerId: string, ownReservationId: string | null): Promise<boolean> {
  const [offer] = await tx<{ unit: string | null; from: string; to: string }[]>`
    select unit_resource_id as unit, nights_from::text as from, nights_to::text as to from offers where id = ${offerId}::uuid`
  if (!offer?.unit) return true
  await tx`select pg_advisory_xact_lock(hashtext(${'flat:' + offer.unit}))`
  const [taken] = await tx`
    select 1 from reservations r where r.unit_resource_id = ${offer.unit} and r.resource_id is distinct from ${ownReservationId}
      and r.lifecycle_state <> all(${NOT_CURRENT_STATES as unknown as string[]})
      and r.arrival_date < ${offer.to}::date and r.departure_date > ${offer.from}::date
    limit 1`
  return !taken
}

/**
 * Offers on the case that ran out unanswered by `at`. No answer is not a yes:
 * nothing is booked or cancelled, the job goes back to Central Ops' decision,
 * and a person in Guest Communication contacts the guest. Answers how many ran out.
 */
export async function expireOffers(ctx: Ctx, caseId: string, at: Date): Promise<number> {
  const { tx } = ctx
  const kase = await lockCase(tx, caseId, ctx.stamp)
  if (!kase) return 0
  const offers = await tx<OfferRow[]>`
    select id::text, case_id, job_id, option_id, kind, title, status, answer_by from offers
    where case_id = ${caseId} and status = 'open' and answer_by <= ${at} for update`
  for (const offer of offers) {
    await tx`update offers set status = 'expired' where id = ${offer.id}`
    const job = await lockJob(tx, offer.job_id)
    if (job && job.status === 'waiting' && job.waitingFor === 'guest') await decideAgain(tx, job.id)
    await insertEvent(tx, { caseId, jobId: offer.job_id, kind: 'offer_expired', actor: { kind: 'system' }, visibility: 'internal', summary: `No answer to: ${offer.title}. Nothing was booked or cancelled.`, data: { offerId: offer.id } }, ctx.stamp())
    await insertEvent(tx, { caseId, kind: 'offer_expired', actor: { kind: 'system' }, visibility: 'guest', guestLine: EXPIRED_LINE }, ctx.stamp())
    await toPerson(ctx, kase, `The guest did not answer the offer "${offer.title}" in time. No answer is not a yes: nothing was booked or cancelled. Contact the guest; Central Ops can offer it again.`)
    ctx.out.changedJob(offer.job_id)
  }
  if (offers.length) {
    ctx.out.changedCase(caseId)
    await refreshCase(ctx, caseId)
  }
  return offers.length
}
