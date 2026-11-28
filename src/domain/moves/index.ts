// Moves: another place for the guest to stay, and the one offer they say yes
// or no to. Pure: casework prepares the options and enforces the answers with
// these rules; the admin dashboard and the guest app show them. Words follow
// GLOSSARY.md (Move, Offer, Central Ops, Guest Experience) and
// data/HOW_WE_WORK.md §10:
//
// - Arbio's order for a flat: same building first, then nearby (the same
//   property), then anywhere in the city. It must fit everyone.
// - The guest gets one option at a time, any downgrade said plainly, and the
//   question yes or no. No answer is not a yes.
// - When no flat is free: a hotel up to a price cap, or cancelling the unused
//   nights with a refund. Refunds are Guest Experience's.
import type { DecisionOption, PreparedOffer } from '../events/index.ts'

/** What Arbio pays for a hotel at most, per night. Our assumption: the data pack leaves out money amounts. */
export const HOTEL_CAP_EUR_PER_NIGHT = 150
/** How long the guest has to answer an offer. After that it runs out and nothing changes. */
export const ANSWER_WITHIN_MS = 60 * 60_000

export type OfferKind = PreparedOffer['kind']
export type OfferStatus = 'open' | 'accepted' | 'declined' | 'expired' | 'withdrawn'

/** The stay the guest wants to leave, as the move rules see it. Dates are YYYY-MM-DD. */
export type MoveStay = {
  unitId: string
  unitName: string
  buildingId: string | null
  propertyId: string | null
  guests: number
  bedrooms: number
  nightlyRate: number
  totalPaid: number
  departureDate: string
}

/** A flat free for every night asked for. */
export type FreeFlat = {
  unitId: string
  unitName: string
  buildingId: string | null
  propertyId: string | null
  maxOccupancy: number
  bedrooms: number
  /** Its building has an open problem (a building job): never offered. */
  buildingProblem: boolean
}

/** The nights an offer covers: from the first night to the morning after the last. */
export type Nights = { from: string; to: string }

const day = (date: string) => new Date(`${date}T12:00:00Z`)
const addDays = (date: string, days: number) => {
  const d = day(date)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
export const nightCount = (nights: Nights) => Math.round((day(nights.to).getTime() - day(nights.from).getTime()) / 86_400_000)
const later = (a: string, b: string) => (a > b ? a : b)

/**
 * The nights still to cover: from today (or the morning after the nights
 * already covered by an offer the guest has or accepted) until departure, or
 * only one night when the guest asked for tonight. Null when nothing is left.
 */
export function nightsToCover(input: { today: string; departureDate: string; coveredUntil: string | null; tonightOnly: boolean }): Nights | null {
  const from = later(input.today, input.coveredUntil ?? input.today)
  const to = input.tonightOnly ? addDays(from, 1) : input.departureDate
  const last = to > input.departureDate ? input.departureDate : to
  return last > from ? { from, to: last } : null
}

const locality = (stay: MoveStay, flat: FreeFlat) =>
  stay.buildingId && flat.buildingId === stay.buildingId ? 0 : stay.propertyId && flat.propertyId === stay.propertyId ? 1 : 2

/**
 * The flats that fit everyone, in Arbio's order: the same building, then the
 * same property, then the city; within each, no downgrade before a downgrade,
 * and the closest in size first. Never the guest's own flat, and never one in
 * a building with an open problem.
 */
export function rankFlats(stay: MoveStay, flats: readonly FreeFlat[]): FreeFlat[] {
  return flats
    .filter((f) => f.unitId !== stay.unitId && !f.buildingProblem && f.maxOccupancy >= stay.guests)
    .map((f) => ({ f, key: [locality(stay, f), f.bedrooms < stay.bedrooms ? 1 : 0, Math.abs(f.bedrooms - stay.bedrooms)] }))
    .sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.key[2] - b.key[2] || a.f.unitName.localeCompare(b.f.unitName))
    .map((x) => x.f)
}

/** The downgrade, said plainly, or null when the flat is as big or bigger. */
export function downgradeOf(stay: MoveStay, flat: Pick<FreeFlat, 'bedrooms'>): string | null {
  if (flat.bedrooms >= stay.bedrooms) return null
  if (flat.bedrooms === 0) return 'It is a studio, so it is smaller than your apartment.'
  const fewer = stay.bedrooms - flat.bedrooms
  return `It has ${flat.bedrooms} bedroom${flat.bedrooms === 1 ? '' : 's'}, ${fewer === 1 ? 'one' : fewer} fewer than your apartment.`
}

/**
 * What the guest gets back for unused nights: the nightly rate for each,
 * never more than they paid less what was refunded already.
 */
export function refundFor(stay: Pick<MoveStay, 'nightlyRate' | 'totalPaid'>, nights: Nights, alreadyRefunded = 0): number {
  return Math.max(0, Math.min(stay.nightlyRate * nightCount(nights), stay.totalPaid - alreadyRefunded))
}

/** How many flats Central Ops gets to choose from, best first. */
export const FLATS_OFFERED = 2

/** The option id of a move to this flat: keyed on the flat, so a declined flat stays declined and another can follow. */
export const moveOptionId = (unitId: string) => `move-${unitId}`

const dateForGuest = (date: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(day(date)).replace(',', '')
const nightsForGuest = (nights: Nights, today: string) =>
  nightCount(nights) === 1
    ? nights.from === today
      ? 'tonight'
      : `the night of ${dateForGuest(nights.from)}`
    : `${nightCount(nights)} nights, from ${nights.from === today ? 'tonight' : dateForGuest(nights.from)} until ${dateForGuest(nights.to)}`
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * The options for Central Ops, in Arbio's order: the best free flats, a hotel
 * up to the cap, and, when the nights run to departure, cancelling them with
 * a refund. Each carries the offer the guest gets if it is chosen, written
 * for the guest.
 */
export function prepareMoveOptions(input: {
  stay: MoveStay
  flats: readonly FreeFlat[]
  nights: Nights
  today: string
  alreadyRefunded?: number
  /** A flat Central Ops picked itself (the calendar's Relocate): offered too when it fits, even if it is not among the best FLATS_OFFERED. */
  include?: string
}): DecisionOption[] {
  const { stay, nights, today } = input
  const n = nightCount(nights)
  const when = nightsForGuest(nights, today)
  const options: DecisionOption[] = []

  const ranked = rankFlats(stay, input.flats)
  const picked = ranked.filter((f, i) => i < FLATS_OFFERED || f.unitId === input.include)
  for (const flat of picked) {
    const downgrade = downgradeOf(stay, flat)
    const where = locality(stay, flat) === 0 ? 'in your building' : locality(stay, flat) === 1 ? 'at the same address' : 'in the same city'
    const size = flat.bedrooms === 0 ? 'a studio' : `${plural(flat.bedrooms, 'bedroom')}`
    options.push({
      id: moveOptionId(flat.unitId),
      label: `Move to ${flat.unitName} (${size}, ${where}) for ${plural(n, 'night')}${downgrade ? ', a downgrade' : ''}`,
      costEur: 0,
      needsOwnerConsent: false,
      offer: {
        kind: 'move',
        unitId: flat.unitId,
        from: nights.from,
        to: nights.to,
        title: `Move to ${flat.unitName}`,
        details: `Another Arbio apartment ${where}, ${size}, for ${when}, at no extra cost. We move your booking and send you the new check-in details here.`,
        ...(downgrade ? { downgrade } : {}),
      },
    })
  }

  options.push({
    id: 'hotel',
    label: `Hotel nearby for ${plural(n, 'night')}, up to ${HOTEL_CAP_EUR_PER_NIGHT} € a night`,
    costEur: HOTEL_CAP_EUR_PER_NIGHT * n,
    needsOwnerConsent: false,
    offer: {
      kind: 'hotel',
      from: nights.from,
      to: nights.to,
      title: `A hotel nearby for ${n === 1 && nights.from === today ? 'tonight' : plural(n, 'night')}`,
      details: `We book and pay a hotel room for ${plural(stay.guests, 'guest')} close to the apartment, for ${when}. Your apartment stays yours, and you can leave your things there.`,
    },
  })

  // A refund cancels the rest of the stay: only for nights that run to departure.
  const amount = nights.to === stay.departureDate ? refundFor(stay, nights, input.alreadyRefunded ?? 0) : 0
  if (amount > 0) {
    const leave = nights.from === today ? 'today' : `on ${dateForGuest(nights.from)}`
    options.push({
      id: 'refund',
      label: `Cancel ${plural(n, 'night')} and refund ${amount} €`,
      costEur: amount,
      needsOwnerConsent: false,
      offer: {
        kind: 'refund',
        from: nights.from,
        to: nights.to,
        amountEur: amount,
        title: `Cancel ${plural(n, 'night')} and get ${amount} € back`,
        details: `You check out ${leave} instead of ${dateForGuest(stay.departureDate)}, and we refund the ${plural(n, 'night')} you do not use: ${amount} €. Our Guest Experience team sends it.`,
      },
    })
  }
  return options
}

/** By when the guest answers an offer made at `at`. */
export const answerBy = (at: Date) => new Date(at.getTime() + ANSWER_WITHIN_MS)

const hhmm = (at: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }).format(at)

/** The line the guest reads when an offer is made: the one option and the question. */
export const offeredLine = (offer: Pick<PreparedOffer, 'title'>, by: Date) =>
  `We have one option for you: ${offer.title}. Please answer yes or no on your request by ${hhmm(by)}.`

export type Refusal = { code: 'not_found' | 'not_allowed' | 'conflict'; reason: string }

/**
 * Whether Central Ops may offer this option to the guest now: one option at a
 * time (the case has no open offer), and never one the guest already said no to.
 */
export function mayOffer(input: { optionId: string; openOfferOnCase: boolean; declined: readonly string[] }): Refusal | null {
  if (input.openOfferOnCase) return { code: 'conflict', reason: 'the guest has an offer to answer first: one option at a time' }
  if (input.declined.includes(input.optionId)) return { code: 'conflict', reason: 'the guest already said no to this option' }
  return null
}

/** Whether the guest may still answer: the offer is open and has not run out. */
export function mayAnswer(offer: { status: OfferStatus; answerBy: Date }, at: Date): Refusal | null {
  if (offer.status === 'expired' || (offer.status === 'open' && at > offer.answerBy)) return { code: 'conflict', reason: 'the offer ran out; a colleague will contact you' }
  if (offer.status === 'withdrawn') return { code: 'conflict', reason: 'this option is no longer on offer' }
  if (offer.status !== 'open') return { code: 'conflict', reason: 'you already answered this offer' }
  return null
}

/** What happens after the guest's answer. */
export type AfterAnswer =
  /** Yes: Central Ops carries it out; a refund goes to Guest Experience. */
  | { next: 'carry_out'; toGuestExperience: boolean; guestLine: string }
  /** No: Central Ops chooses again among the options left. */
  | { next: 'decide_again'; remaining: DecisionOption[]; guestLine: string }
  /** No, and nothing is left to offer: the guest stays, and a person takes the case. */
  | { next: 'nothing_left'; guestLine: string }

export function afterAnswer(input: { options: readonly DecisionOption[]; declined: readonly string[]; offer: { optionId: string; kind: OfferKind }; answer: 'yes' | 'no' }): AfterAnswer {
  if (input.answer === 'yes') {
    const refund = input.offer.kind === 'refund'
    return {
      next: 'carry_out',
      toGuestExperience: refund,
      guestLine: refund ? 'You said yes. We are arranging your refund.' : 'You said yes. We are booking it now.',
    }
  }
  const declined = new Set([...input.declined, input.offer.optionId])
  const remaining = input.options.filter((o) => !declined.has(o.id))
  return remaining.length
    ? { next: 'decide_again', remaining, guestLine: 'You said no. We will come back to you with another option.' }
    : { next: 'nothing_left', guestLine: 'You said no. A colleague will contact you about what we can do instead.' }
}

/** Said to the guest when an offer runs out unanswered: nothing was booked or cancelled. */
export const EXPIRED_LINE = 'We did not hear back from you in time, so nothing was booked or cancelled. A colleague will contact you.'

/** The guest's words for a finished move job, by the option chosen. */
export function doneLine(decision: string | null): string {
  return decision === 'refund' ? 'Your refund is on its way.' : decision === 'hotel' ? 'Your hotel is booked.' : 'Your move is arranged.'
}

/** Whether any prepared option moves the guest to a free Arbio apartment (option ids are `move-<unitId>`). */
export const hasFreeFlat = (options: readonly DecisionOption[]): boolean => options.some((o) => o.offer?.kind === 'move')

/** The reply sent to the guest right after asking Central Ops for another place to stay. */
export function moveRequestReply(input: { guestName: string; nights: Nights; today: string; options: readonly DecisionOption[] }): string {
  const firstName = input.guestName.split(/\s+/)[0]
  const tonight = input.nights.from === input.today
  const when =
    tonight && nightCount(input.nights) === 1
      ? 'for tonight'
      : tonight
        ? 'from tonight until you leave'
        : `from ${input.nights.from === input.today ? 'today' : 'the next night'} until you leave`
  return `I am sorry, ${firstName}. I asked our team for another place for you to stay ${when}. ${
    hasFreeFlat(input.options) ? 'There may be a free Arbio apartment for you.' : 'No other Arbio apartment is free, so we are looking at a hotel nearby.'
  } You will get one option on your request and decide yes or no; nothing changes until you say yes. I will write to you as soon as it is there.`
}
