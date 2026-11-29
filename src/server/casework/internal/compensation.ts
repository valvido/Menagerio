// Compensation above what the agent may offer goes to the Guest Experience
// desk (plan package 18, design/screens/GX-Desk). Words follow GLOSSARY.md;
// the options and limits are the house rules in src/domain/compensation.
//
//   askForCompensation   the agent's tool: the case goes on the desk with what
//                        the decision rests on (how bad, how long, our miss)
//   compensationAsked    the same, from Guest Communication on the case
//   compensationDecided  Priya (or Guest Communication at weekends, within its
//                        limits) picks one option and writes the message: the
//                        guest gets it in the chat and on their request, and a
//                        refund goes to FinOps
import { z } from 'zod'
import { agentCompensation, compensationOptions, draftMessage, guestLineFor, levelFor, mayDecide, waitsForFix, type CompensationFacts, type CompensationOption } from '../../../domain/compensation/index.ts'
import type { CompensationAsk } from '../../../domain/events/index.ts'
import { eur } from '../../../domain/money/index.ts'
import { adminDeskOf } from '../../../domain/teams/index.ts'
import { actorRow, AGENT, type Ctx, type EventOf } from './context.ts'
import { requestMoney } from './money.ts'
import { refuse } from './outcome.ts'
import { firstName, insertEvent, insertMessage, lockReservation, type ActorRow } from './store.ts'
import { tool } from './tool.ts'
import { ensureCase, note, sayToGuest, type ToolCtx } from './tools.ts'

/** What the guest reads on their request once it is on the desk. */
const ASKED_LINE = 'Our Guest Experience team is looking at compensation for you.'

/**
 * Puts a case on the Guest Experience desk. One request waits per case: asking
 * again while one waits changes nothing and answers false.
 */
export async function askCompensation(ctx: Ctx, input: { caseId: string; reservationId: string; ask: CompensationAsk; by: ActorRow }): Promise<boolean> {
  const { tx } = ctx
  const { ask } = input
  const [row] = await tx<{ id: string }[]>`
    insert into compensation_requests (case_id, reservation_resource_id, reason, asks, asked_percent, asked_eur, problem,
                                       core_function, nights_affected, fixed_at, our_miss, asked_by_kind, asked_by_id, created_at)
    values (${input.caseId}, ${input.reservationId}, ${ask.reason}, ${ask.asks}, ${ask.askedPercent ?? null},
            ${ask.askedPercent ? null : (ask.askedEur ?? null)}, ${ask.problem}, ${ask.coreFunction}, ${ask.nightsAffected},
            ${ask.fixedAt ?? null}, ${ask.ourMiss ?? null}, ${input.by.kind}, ${input.by.personId ?? null}, ${ctx.stamp()})
    on conflict (case_id) where status = 'waiting' do nothing
    returning id::text`
  if (!row) return false
  await insertEvent(
    tx,
    { caseId: input.caseId, kind: 'compensation_asked', actor: input.by, visibility: 'internal', summary: `Handed to Guest Experience for compensation: ${ask.asks}`, data: { requestId: row.id } },
    ctx.stamp(),
  )
  await insertEvent(tx, { caseId: input.caseId, kind: 'compensation_asked', actor: { kind: 'system' }, visibility: 'guest', guestLine: ASKED_LINE }, ctx.stamp())
  ctx.out.changedCase(input.caseId)
  return true
}

/** Guest Communication (or Guest Experience itself) puts a case on the desk. */
export async function compensationAsked(ctx: Ctx<EventOf<'compensation.asked'>>) {
  const { tx, event } = ctx
  if (!(await deskOf(ctx))) return refuse('not_allowed', 'only Guest Communication or Guest Experience asks for compensation')
  const [kase] = await tx<{ reservation_resource_id: string | null }[]>`select reservation_resource_id from cases where id = ${event.caseId}`
  if (!kase) return refuse('not_found', `no case ${event.caseId}`)
  if (!kase.reservation_resource_id) return refuse('not_allowed', 'the case has no stay to compensate')
  await lockReservation(tx, kase.reservation_resource_id, ctx.stamp)
  if (!(await askCompensation(ctx, { caseId: event.caseId, reservationId: kase.reservation_resource_id, ask: event.ask, by: actorRow(event.actor) }))) {
    return refuse('conflict', `${event.caseId} is already waiting for a compensation decision`)
  }
}

const askArgs = z.object({
  reason: z.enum(['promise_not_kept', 'left_flat', 'asks_back', 'after_fix']).describe('promise_not_kept: we promised something and did not do it; left_flat: the guest left the flat; asks_back: the guest asks for money back; after_fix: decide once the problem is fixed'),
  asks: z.string().trim().min(1).max(300).describe('What the guest asks for, in a few words: "40% back", "the hotel 148 € and the last night"'),
  askedPercent: z.number().positive().max(100).optional().describe('The share of the stay the guest asks back, if they named one'),
  askedEur: z.number().positive().max(100_000).optional().describe('The amount the guest asks, if they named one'),
  problem: z.string().trim().min(1).max(200).describe('The problem in two or three words: "No heat"'),
  coreFunction: z.boolean().describe('Heating, hot water, a bed or a way in was missing'),
  nightsAffected: z.number().int().min(0).max(365),
  fixedAt: z.iso.datetime({ offset: true }).optional().describe('When it was fixed; leave out while it is not'),
  ourMiss: z.string().trim().min(1).max(300).optional().describe('What we did wrong besides the problem: "No follow-up"'),
})

/** The agent's tool: compensation above its limit goes to Guest Experience, never an amount promised. */
export const askForCompensation = tool({
  name: 'askForCompensation',
  description:
    'The guest asks for money back or compensation above what you may offer: hands the case to Guest Experience, who decide (at weekends Guest Communication within its limits). Give the facts the decision rests on. The guest is told Guest Experience is looking at it; never promise an amount. Fix first, compensate second.',
  parameters: askArgs,
  whileColleagueHolds: 'run',
  async run(ctx, args) {
    const kase = await ensureCase(ctx)
    const stay = ctx.session.stay
    if (!kase || !stay) return
    await askCompensation(ctx, { caseId: kase.id, reservationId: stay.reservationId, ask: args, by: AGENT })
  },
})

/** The admin desk of the event's sender (Guest Communication, Guest Experience), or null. */
async function deskOf(ctx: Ctx) {
  const actor = ctx.event.actor
  if (actor.kind !== 'colleague') return null
  const [team] = await ctx.tx<{ name: string }[]>`select name from people where id = ${actor.teamId} and type = 'Team'`
  return adminDeskOf(team?.name)
}

type RequestRow = {
  id: string
  case_id: string
  reservation_resource_id: string
  status: 'waiting' | 'decided'
  reason: CompensationFacts['reason']
  problem: string
  core_function: boolean
  nights_affected: number
  asked_percent: number | null
  asked_eur: number | null
  fixed_at: Date | null
}

/**
 * A colleague decides a request: one of the options the domain works out
 * for it, within their limits (mayDecide), and the message the guest gets.
 * A refund goes to FinOps (requestMoney, which also keeps refunds within what
 * the guest paid). Refused, changing nothing, when the request is not waiting,
 * waits for the fix, or the option is above the sender's limits.
 */
export async function compensationDecided(ctx: Ctx<EventOf<'compensation.decided'>>) {
  const { tx, event } = ctx
  const desk = await deskOf(ctx)
  const [found] = await tx<{ reservation_resource_id: string }[]>`select reservation_resource_id from compensation_requests where id = ${event.requestId}::uuid`
  if (!found) return refuse('not_found', `no compensation request ${event.requestId}`)
  // The stay's lock first (as every casework event on it, and requestMoney), then the row.
  await lockReservation(tx, found.reservation_resource_id, ctx.stamp)
  const [request] = await tx<RequestRow[]>`
    select q.id::text, q.case_id, q.reservation_resource_id, q.status::text, q.reason::text, q.problem, q.core_function, q.nights_affected,
           q.asked_percent::float8 as asked_percent, q.asked_eur::float8 as asked_eur, coalesce(q.fixed_at, c.resolved_at) as fixed_at
    from compensation_requests q join cases c on c.id = q.case_id
    where q.id = ${event.requestId}::uuid for update of q`
  if (request.status !== 'waiting') return refuse('conflict', 'this request is already decided')
  if (waitsForFix(request.reason, request.fixed_at)) return refuse('conflict', 'fix first, compensate second: the problem is not fixed yet')

  const [stay] = await tx<{ guest: string; paid: number; rate: number; arrival: string; departure: string }[]>`
    select guest_full_name as guest, coalesce((doc ->> 'totalPaid')::numeric, 0)::float8 as paid,
           coalesce((doc -> 'pricing' ->> 'nightlyRate')::numeric, 0)::float8 as rate,
           arrival_date::text as arrival, departure_date::text as departure
    from reservations where resource_id = ${request.reservation_resource_id}`
  const options = compensationOptions(
    {
      reason: request.reason,
      problem: request.problem,
      coreFunction: request.core_function,
      nightsAffected: request.nights_affected,
      askedPercent: request.asked_percent,
      askedEur: request.asked_eur,
    },
    { totalPaid: stay.paid, nightlyRate: stay.rate, arrival: stay.arrival, departure: stay.departure },
  )
  const option = options.find((o) => o.id === event.optionId)
  if (!option) return refuse('not_found', `no option ${event.optionId} for this request`)
  const may = mayDecide(desk, option.level, new Date(event.at))
  if (!may.ok) return refuse('not_allowed', may.reason)

  const by = actorRow(event.actor)
  await writeDecision(ctx, { request, option, message: event.message, by })
  // The guest gets the message in their chat, and the decision on their request.
  const author = by.personId ? await firstName(tx, by.personId) : null
  await insertMessage(tx, { reservationId: request.reservation_resource_id, caseId: request.case_id, author: by, authorName: author, visibility: 'guest', body: event.message }, ctx.stamp())
}

/**
 * Stores a decided request: the option and the message, a refund sent to
 * FinOps, the decision on the case's timeline and on the guest's request.
 * The message itself reaches the guest through the caller.
 */
async function writeDecision(
  ctx: Ctx,
  input: { request: Pick<RequestRow, 'id' | 'case_id' | 'reservation_resource_id' | 'problem'>; option: CompensationOption; message: string; by: ActorRow },
) {
  const { tx } = ctx
  const { request, option, by } = input
  const moneyItemId =
    option.kind === 'refund'
      ? await requestMoney(ctx, { kind: 'refund', reservationId: request.reservation_resource_id, amountEur: option.amountEur, reason: `Compensation: ${request.problem}`, caseId: request.case_id }, by)
      : null
  const at = ctx.stamp()
  await tx`
    update compensation_requests
    set status = 'decided', option_id = ${option.id}, kind = ${option.kind}, amount_eur = ${option.amountEur}, message = ${input.message},
        money_item_id = ${moneyItemId}, decided_by_id = ${by.personId ?? null}, decided_at = ${at}
    where id = ${request.id}::uuid`
  await insertEvent(
    tx,
    { caseId: request.case_id, kind: 'compensation_decided', actor: by, visibility: 'internal', summary: `Compensation decided: ${option.kind === 'refund' ? 'refund' : 'voucher'} of ${eur(option.amountEur)}`, data: { requestId: request.id, optionId: option.id, moneyItemId } },
    ctx.stamp(),
  )
  await insertEvent(tx, { caseId: request.case_id, kind: 'compensation_decided', actor: { kind: 'system' }, visibility: 'guest', guestLine: guestLineFor(option) }, ctx.stamp())
  ctx.out.changedCase(request.case_id)
}

/**
 * The agent gives compensation itself, standing in for Guest Communication:
 * within Guest Communication's limits it decides at once (the refund goes to
 * FinOps, the guest is told the amount); above them, or when the guest names
 * more, the case goes to the Guest Experience desk. Fix first, compensate
 * second: refused while a problem to decide after its fix is not fixed.
 */
async function give(ctx: ToolCtx, args: z.infer<typeof askArgs>) {
  const kase = await ensureCase(ctx)
  const stay = ctx.session.stay
  if (!kase || !stay) return
  const { tx } = ctx
  const [fixed] = await tx<{ resolved_at: Date | null }[]>`select resolved_at from cases where id = ${kase.id}`
  if (waitsForFix(args.reason, args.fixedAt ?? fixed?.resolved_at ?? null)) {
    return note(ctx, 'agent_tool_refused', 'No compensation yet: fix first, compensate second', { call: 'giveCompensation' })
  }
  const [paid] = await tx<{ guest: string; paid: number; rate: number; arrival: string; departure: string; channel: string }[]>`
    select guest_full_name as guest, coalesce((doc ->> 'totalPaid')::numeric, 0)::float8 as paid,
           coalesce((doc -> 'pricing' ->> 'nightlyRate')::numeric, 0)::float8 as rate,
           arrival_date::text as arrival, departure_date::text as departure, coalesce(doc ->> 'channelName', 'direct') as channel
    from reservations where resource_id = ${stay.reservationId}`
  const facts: CompensationFacts = {
    reason: args.reason,
    problem: args.problem,
    coreFunction: args.coreFunction,
    nightsAffected: args.nightsAffected,
    askedPercent: args.askedPercent ?? null,
    askedEur: args.askedPercent ? null : (args.askedEur ?? null),
  }
  const [given] = await tx<{ onCase: number; onStay: number }[]>`
    select count(*) filter (where case_id = ${kase.id})::int as "onCase", coalesce(sum(amount_eur), 0)::float8 as "onStay"
    from compensation_requests where reservation_resource_id = ${stay.reservationId} and status = 'decided'`
  if (given.onCase > 0) return note(ctx, 'agent_tool_refused', 'No compensation given: this case was compensated already', { call: 'giveCompensation' })
  let choice = agentCompensation(compensationOptions(facts, { totalPaid: paid.paid, nightlyRate: paid.rate, arrival: paid.arrival, departure: paid.departure }))
  // Guest Communication's limits hold for the stay, not each case: more on top goes to Guest Experience.
  if ('give' in choice && levelFor(given.onStay + choice.give.amountEur, paid.paid) !== 'guest_communication') {
    choice = { toDesk: 'with what this stay got already, it is above Guest Communication limits' }
  }
  if ('toDesk' in choice) {
    // Above what the agent may give: Guest Experience decides, the guest is told they are looking at it.
    await askCompensation(ctx, { caseId: kase.id, reservationId: stay.reservationId, ask: args, by: AGENT })
    await insertEvent(tx, { caseId: kase.id, kind: 'compensation_asked', actor: AGENT, visibility: 'internal', summary: `To Guest Experience: ${choice.toDesk}` }, ctx.stamp())
    return
  }
  // A decided request straight away: written as asked, then decided by the agent.
  const [row] = await tx<{ id: string }[]>`
    insert into compensation_requests (case_id, reservation_resource_id, reason, asks, asked_percent, asked_eur, problem,
                                       core_function, nights_affected, fixed_at, our_miss, asked_by_kind, created_at)
    values (${kase.id}, ${stay.reservationId}, ${args.reason}, ${args.asks}, ${facts.askedPercent}, ${facts.askedEur}, ${args.problem},
            ${args.coreFunction}, ${args.nightsAffected}, ${args.fixedAt ?? null}, ${args.ourMiss ?? null}, 'agent', ${ctx.stamp()})
    on conflict (case_id) where status = 'waiting' do nothing
    returning id::text`
  if (!row) return note(ctx, 'agent_tool_refused', 'No compensation given: Guest Experience is already deciding on this case', { call: 'giveCompensation' })
  const message = draftMessage({ guestName: paid.guest, problem: args.problem, ourMiss: args.ourMiss ?? null, option: choice.give, channel: paid.channel })
  await writeDecision(ctx, { request: { id: row.id, case_id: kase.id, reservation_resource_id: stay.reservationId, problem: args.problem }, option: choice.give, message, by: AGENT })
  await sayToGuest(ctx, message)
}

export const giveCompensation = tool({
  name: 'giveCompensation',
  description:
    'Give the guest compensation yourself, as Guest Communication does, once the fix is under way or done (fix first, compensate second). ' +
    'Code works out the amount from the facts (nights affected, a core function missing, what the guest asks) within Guest Communication\'s limits, ' +
    'tells the guest the amount and sends a refund to FinOps. Above the limits, or when the guest asks more, it goes to Guest Experience by itself. ' +
    'A threat of a bad review never changes the amount. Do not reply about the amount yourself.',
  parameters: askArgs,
  whileColleagueHolds: 'suggest',
  async run(ctx, args) {
    await give(ctx, args)
  },
})
