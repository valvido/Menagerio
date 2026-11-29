// Compensation for a problem during a stay (GLOSSARY: Compensation), as the
// Guest Experience desk weighs it (design/screens/GX-Desk, plan package 18).
// Pure: no I/O. The web shows the options and limits from here; the server
// enforces the same limits on every decision.
//
// House rules (data/HOW_WE_WORK.md "Compensation", the Playbook rule
// "Goodwill credit"): compensation depends on how bad the problem was and how
// long it lasted. Guest Communication decides within its limits; above them
// Guest Experience approves; very large ones need senior people and Finance.
// A threat of a bad review does not change the amount.

import { eur } from '../money/index.ts'

/** Why the guest is on the desk. */
export type CompensationReason = 'promise_not_kept' | 'left_flat' | 'asks_back' | 'after_fix'

export const REASON_LABEL: Record<CompensationReason, string> = {
  promise_not_kept: 'Promise not kept',
  left_flat: 'Left the flat',
  asks_back: 'Asks something back',
  after_fix: 'Decide after the fix',
}

/** Who may decide an amount: within Guest Communication's limits, Guest Experience's, or above both. */
export type LimitLevel = 'guest_communication' | 'guest_experience' | 'senior'

/**
 * The house limits, enforced in code. An amount is within a team's limit when
 * it is at most `maxEur` and at most `maxShareOfStay` of what the guest paid.
 * The Playbook rule "Goodwill credit" says the same in words.
 */
export const COMPENSATION_LIMITS = {
  guestCommunication: { maxEur: 150, maxShareOfStay: 0.25 },
  guestExperience: { maxEur: 500, maxShareOfStay: 0.5 },
} as const

const within = (amount: number, paid: number, limit: { maxEur: number; maxShareOfStay: number }) =>
  amount <= limit.maxEur && amount <= paid * limit.maxShareOfStay + 0.005

/** Which limit an amount falls under, for a stay the guest paid `paid` for. */
export function levelFor(amount: number, paid: number): LimitLevel {
  if (within(amount, paid, COMPENSATION_LIMITS.guestCommunication)) return 'guest_communication'
  if (within(amount, paid, COMPENSATION_LIMITS.guestExperience)) return 'guest_experience'
  return 'senior'
}

/** How an option stands against the limits, as the desk marks it. */
export const LEVEL_LABEL: Record<LimitLevel, string> = {
  guest_communication: 'within Guest Communication limits',
  guest_experience: 'above Guest Communication limits',
  senior: 'above Guest Experience limits · senior people and Finance',
}

/** What we know about the stay. */
export type CompensationStay = {
  /** What the guest paid, in EUR. */
  totalPaid: number
  /** The nightly rate; 0 when unknown (then what was paid, spread over the nights). */
  nightlyRate: number
  arrival: string // YYYY-MM-DD
  departure: string // YYYY-MM-DD
}

/** What the agent (or Guest Communication) wrote down when it handed the case to Guest Experience. */
export type CompensationFacts = {
  reason: CompensationReason
  /** "No heat". */
  problem: string
  /** Heating, hot water, a bed, a way in: the flat could not be used as it should. */
  coreFunction: boolean
  nightsAffected: number
  /** What the guest asks for, if they named it: a share of the stay or an amount. */
  askedPercent: number | null
  askedEur: number | null
}

export type CompensationOption = {
  /** Stable per request: the server finds the chosen one by it. */
  id: 'nights' | 'asked' | 'voucher'
  /** A refund goes to FinOps; a voucher is credit for a next stay. */
  kind: 'refund' | 'voucher'
  amountEur: number
  label: string
  level: LimitLevel
}

const DAY = 86_400_000
export const nightsOf = (stay: Pick<CompensationStay, 'arrival' | 'departure'>) =>
  Math.max(0, Math.round((Date.parse(`${stay.departure}T12:00:00Z`) - Date.parse(`${stay.arrival}T12:00:00Z`)) / DAY))

const cents = (n: number) => Math.round(n * 100) / 100
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** The nightly rate, or what was paid spread over the nights. */
export function nightlyRateOf(stay: CompensationStay): number {
  if (stay.nightlyRate > 0) return stay.nightlyRate
  const nights = nightsOf(stay)
  return nights > 0 ? cents(stay.totalPaid / nights) : 0
}

/**
 * The options the agent proposes for one request, each with its amount and
 * where it stands against the limits:
 *   nights   the nights affected refunded: in full when a core function was
 *            missing, half otherwise
 *   asked    what the guest asked for, when they named it
 *   voucher  one night's rate as credit for a next stay
 * Never more back than the guest paid. The review deadline and any threat of a
 * bad review play no part.
 */
export function compensationOptions(facts: CompensationFacts, stay: CompensationStay): CompensationOption[] {
  const paid = Math.max(0, stay.totalPaid)
  const rate = nightlyRateOf(stay)
  const options: CompensationOption[] = []
  const add = (id: CompensationOption['id'], kind: CompensationOption['kind'], amount: number, label: string) => {
    const amountEur = cents(Math.min(amount, kind === 'refund' ? paid : Infinity))
    if (amountEur <= 0) return
    if (options.some((o) => o.kind === kind && o.amountEur === amountEur)) return
    options.push({ id, kind, amountEur, label: `${label} · ${eur(amountEur)}`, level: levelFor(amountEur, paid) })
  }

  const n = Math.max(0, Math.floor(facts.nightsAffected))
  if (n > 0) {
    const night = n === 1 ? 'the night' : `the ${n} nights`
    add('nights', 'refund', facts.coreFunction ? rate * n : (rate * n) / 2, facts.coreFunction ? `Refund ${night} affected in full` : `Refund half of ${night} affected`)
  }
  if (facts.askedPercent) add('asked', 'refund', (paid * facts.askedPercent) / 100, `${formatPercent(facts.askedPercent)} of the stay, as asked`)
  else if (facts.askedEur) add('asked', 'refund', facts.askedEur, 'What the guest asks, in full')
  add('voucher', 'voucher', rate, 'Voucher for a next stay')
  return options
}

const formatPercent = (p: number) => `${Number.isInteger(p) ? p : p.toFixed(1)}%`

/** What the agent does with a request, standing in for Guest Communication. */
export type AgentCompensation = { give: CompensationOption } | { toDesk: string }

/**
 * The agent stands in for Guest Communication, which decides within its own
 * limits (HOW_WE_WORK: "Guest Communication decides within set limits. Above
 * them Guest Experience approves."):
 *   - the guest named an amount: given when it is within Guest Communication's
 *     limits, else the case goes to Guest Experience (the agent never bargains
 *     a named amount down);
 *   - otherwise the nights affected refunded, else the voucher, whichever is
 *     within the limits first; above them, Guest Experience.
 */
export function agentCompensation(options: readonly CompensationOption[]): AgentCompensation {
  const within = (o: CompensationOption | undefined) => o && o.level === 'guest_communication'
  const asked = options.find((o) => o.id === 'asked')
  if (asked) return within(asked) ? { give: asked } : { toDesk: 'the guest asks more than Guest Communication may give' }
  const nights = options.find((o) => o.id === 'nights')
  if (within(nights)) return { give: nights! }
  const voucher = options.find((o) => o.id === 'voucher')
  if (within(voucher)) return { give: voucher! }
  return { toDesk: options.length ? 'every option is above Guest Communication limits' : 'nothing to offer from the facts given' }
}

/**
 * Fix first, compensate second: a request handed over to "decide after the
 * fix" waits until the problem is fixed (or its case resolved).
 */
export function waitsForFix(reason: CompensationReason, fixedAt: Date | string | null): boolean {
  return reason === 'after_fix' && !fixedAt
}

/** The admin desk a colleague works at (src/domain/teams). */
type Desk = 'guest_communication' | 'guest_experience' | null

const WEEKDAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', weekday: 'short' })
/** Saturday or Sunday in Berlin. */
export const isWeekend = (at: Date) => ['Sat', 'Sun'].includes(WEEKDAY.format(at))

export type MayDecide = { ok: true } | { ok: false; reason: string }

/**
 * May this colleague decide an option of this level now? Guest Experience
 * decides up to its own limits, any day. At weekends Guest Communication
 * decides, within its own limits. Above Guest Experience's limits nobody on
 * the desk decides: senior people and Finance do.
 */
export function mayDecide(desk: Desk, level: LimitLevel, at: Date): MayDecide {
  if (level === 'senior') return { ok: false, reason: 'above Guest Experience limits: senior people and Finance decide' }
  if (desk === 'guest_experience') return { ok: true }
  if (desk === 'guest_communication') {
    if (!isWeekend(at)) return { ok: false, reason: 'Monday to Friday, Guest Experience decides' }
    if (level !== 'guest_communication') return { ok: false, reason: 'above Guest Communication limits: Guest Experience approves' }
    return { ok: true }
  }
  return { ok: false, reason: 'only Guest Experience, or Guest Communication at weekends, decides compensation' }
}

/** The booking channels as people say them, and how many days after check-out the guest may still write a review there. */
const CHANNELS: Record<string, { label: string; reviewDays: number | null }> = {
  airbnbOfficial: { label: 'Airbnb', reviewDays: 14 },
  bookingcom: { label: 'Booking.com', reviewDays: 28 },
  expedia: { label: 'Expedia', reviewDays: null },
  homeaway: { label: 'Vrbo', reviewDays: null },
  direct: { label: 'Direct', reviewDays: null },
}

export const channelLabel = (channel: string) => CHANNELS[channel]?.label ?? channel

const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T12:00:00Z`) + days * DAY).toISOString().slice(0, 10)

/** The last day the guest can write a review on their booking channel (YYYY-MM-DD), or null when the channel has no window we know. */
export function reviewDeadline(channel: string, departure: string): string | null {
  const days = CHANNELS[channel]?.reviewDays
  return days ? addDays(departure, days) : null
}

/** "Airbnb · review window ends today", "Booking.com · review window ends in 3 days", "Direct · no review window". */
export function reviewLine(channel: string, departure: string, today: string): string {
  const last = reviewDeadline(channel, departure)
  const label = channelLabel(channel)
  if (!last) return `${label} · no review window`
  const days = Math.round((Date.parse(`${last}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / DAY)
  if (days < 0) return `${label} · review window closed`
  if (days === 0) return `${label} · review window ends today`
  if (days === 1) return `${label} · review window ends tomorrow`
  return `${label} · review window ends in ${days} days`
}

/** "1 of 4 nights". */
export function howLongLine(nightsAffected: number, stay: Pick<CompensationStay, 'arrival' | 'departure'>): string {
  const total = nightsOf(stay)
  return `${nightsAffected} of ${plural(total, 'night')}`
}

/** What the guest reads on their request once it is decided (guest-visible, no internal words). */
export function guestLineFor(option: Pick<CompensationOption, 'kind' | 'amountEur'>): string {
  return option.kind === 'refund'
    ? `Compensation: we refund ${eur(option.amountEur)}. It reaches you within 5 working days.`
    : `Compensation: a voucher of ${eur(option.amountEur)} for your next stay with us.`
}

/** A first message for the guest, which the colleague edits before sending. */
export function draftMessage(input: { guestName: string; problem: string; ourMiss: string | null; option: Pick<CompensationOption, 'kind' | 'amountEur'>; channel: string }): string {
  const first = input.guestName.trim().split(/\s+/)[0] || 'there'
  const sorry = input.ourMiss
    ? `you’re right, we did not follow up as we said we would. I’m sorry, for that and for the ${input.problem.toLowerCase()}.`
    : `I’m sorry about the ${input.problem.toLowerCase()} during your stay.`
  const what =
    input.option.kind === 'refund'
      ? `We refund ${eur(input.option.amountEur)}; you’ll see it on ${channelLabel(input.channel) === 'Direct' ? 'your card' : channelLabel(input.channel)} within 5 working days.`
      : `We’d like to give you a voucher of ${eur(input.option.amountEur)} for your next stay with us.`
  return `Hi ${first}, ${sorry} ${what}`
}

/** A request on the desk: waiting ones first, the review window that closes first on top, then the oldest. */
export function sortQueue<T extends { status: 'waiting' | 'decided'; review_deadline: string | null; created_at: string; decided_at?: string | null }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'waiting' ? -1 : 1
    if (a.status === 'decided') return (b.decided_at ?? '').localeCompare(a.decided_at ?? '')
    const da = a.review_deadline ?? '9999-12-31'
    const db = b.review_deadline ?? '9999-12-31'
    return da.localeCompare(db) || a.created_at.localeCompare(b.created_at)
  })
}
