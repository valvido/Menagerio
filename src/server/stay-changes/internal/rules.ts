// The rules for changing a stay without a person: checking out later and
// staying longer (data/HOW_WE_WORK.md, processes 1 and 3). Enforced here, in
// code, not only in the agent's instructions. Pure: the stay, the unit's
// calendar, the request and the time in, a decision out.
import type { Actor } from '../../../domain/events/index.ts'

/** A late check-out is sold for "one or two hours" (process 1, step 1). */
export const LATE_CHECK_OUT_HOURS = 2
/** With no arrival that day, check-out can move "into the afternoon" (process 1, step 3), until this time. */
export const LATEST_CHECK_OUT = '15:00'
/** What the cleaner needs between a check-out and the next guest's check-in. */
export const TURNOVER_MINUTES = 120
/**
 * What an hour of late check-out costs. An assumption: Arbio's data pack names
 * no price for this extra. Replace it with the price list.
 */
export const LATE_CHECK_OUT_EUR_PER_HOUR = 15
/** Above this many nights in all, a person decides: a long stay needs a contract addendum (unit notes, Hofgarten Classic 3). */
export const LONG_STAY_NIGHTS = 30

/** What the rules need to know about the stay. */
export type StayForChanges = {
  reservationId: string
  /** Not cancelled, expired or no-show (GLOSSARY: current reservation). */
  current: boolean
  /** YYYY-MM-DD */
  arrivalDate: string
  departureDate: string
  /** The check-out time as booked now, HH:MM. */
  checkOutTime: string
  checkOutAt: Date
  /** What a night costs on this booking, when the booking says. */
  nightlyRate: number | null
  /** The longest stay the unit takes, when it says. */
  maxNights: number | null
}

/** Not the signed-in guest of this reservation, the reservation is not current, or the guest has checked out. */
export type WhoRefusal = 'not_the_guest' | 'not_current' | 'stay_over'

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
const time = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

/** `days` after `date` (YYYY-MM-DD). */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Nights from `from` to `to` (YYYY-MM-DD). */
export function nightsBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000)
}

/** Who and when: the signed-in guest of this current reservation, before they check out. */
function guestBeforeCheckOut(requester: Actor, stay: StayForChanges, now: Date): WhoRefusal | null {
  if (requester.kind !== 'guest' || requester.reservationId !== stay.reservationId) return 'not_the_guest'
  if (!stay.current) return 'not_current'
  if (now >= stay.checkOutAt) return 'stay_over'
  return null
}

export type LateCheckOutDecision =
  /** `already_booked`: this stay has its late check-out. `no_room`: the next guest arrives too early for any. */
  | { do: 'refuse'; reason: WhoRefusal | 'already_booked' | 'no_room' }
  /** Nothing is booked: the latest time possible and its price, for the guest to accept. */
  | { do: 'offer'; because: 'no_time_asked' | 'asked_too_late' | 'not_later'; until: string; hours: number; priceEur: number; nextGuestArrives: boolean }
  | { do: 'book'; until: string; hours: number; priceEur: number }

/**
 * May the guest check out at `until` on their departure day? Only the
 * signed-in guest of a current reservation, before they check out, once per
 * stay. When a new guest arrives that day: at most `LATE_CHECK_OUT_HOURS`
 * later, and never so late that the cleaner has less than `TURNOVER_MINUTES`
 * before that guest's check-in. When nobody arrives: until `LATEST_CHECK_OUT`.
 * Each started hour costs `LATE_CHECK_OUT_EUR_PER_HOUR`.
 */
export function decideLateCheckOut(input: {
  requester: Actor
  stay: StayForChanges
  /** This stay already has a late check-out. */
  alreadyBooked: boolean
  /** The check-in time (HH:MM) of a guest arriving in the unit on the departure day, if one does. */
  nextCheckInTime: string | null
  /** The time the guest asks for (HH:MM), or null when they named none. */
  until: string | null
  now: Date
}): LateCheckOutDecision {
  const who = guestBeforeCheckOut(input.requester, input.stay, input.now)
  if (who) return { do: 'refuse', reason: who }
  if (input.alreadyBooked) return { do: 'refuse', reason: 'already_booked' }

  const standard = minutes(input.stay.checkOutTime)
  const nextGuestArrives = input.nextCheckInTime !== null
  const latest = nextGuestArrives
    ? Math.min(standard + LATE_CHECK_OUT_HOURS * 60, minutes(input.nextCheckInTime!) - TURNOVER_MINUTES)
    : Math.max(standard + LATE_CHECK_OUT_HOURS * 60, minutes(LATEST_CHECK_OUT))
  if (latest <= standard) return { do: 'refuse', reason: 'no_room' }

  const priced = (until: number) => {
    const hours = Math.ceil((until - standard) / 60)
    return { until: time(until), hours, priceEur: hours * LATE_CHECK_OUT_EUR_PER_HOUR }
  }
  if (input.until === null) return { do: 'offer', because: 'no_time_asked', ...priced(latest), nextGuestArrives }
  const asked = minutes(input.until)
  if (asked <= standard) return { do: 'offer', because: 'not_later', ...priced(latest), nextGuestArrives }
  if (asked > latest) return { do: 'offer', because: 'asked_too_late', ...priced(latest), nextGuestArrives }
  return { do: 'book', ...priced(asked) }
}

export type ExtensionDecision =
  /** `unit_taken`: the next guest arrives the day this one leaves. */
  | { do: 'refuse'; reason: WhoRefusal | 'unit_taken' }
  /** A person decides: the booking names no price per night, or the stay would get longer than the agent may book (`LONG_STAY_NIGHTS`, or the unit's longest stay). */
  | { do: 'hand_over'; reason: 'no_rate' | 'long_stay' }
  /** Nothing is booked: until when the unit is free and what a night costs, for the guest to pick a date. */
  | { do: 'offer'; because: 'no_date_asked' | 'asked_too_long' | 'not_later'; freeUntil: string; nights: number; nightlyRate: number; nextGuestArrives: boolean }
  | { do: 'book'; until: string; nights: number; priceEur: number }

/**
 * May the guest stay in the same unit until `until`? Only the signed-in guest
 * of a current reservation, before they check out, and only nights the unit is
 * free: up to the day the next guest arrives, and within the unit's longest
 * stay. A stay that would get longer than `LONG_STAY_NIGHTS` goes to a person.
 * Each added night costs the booking's price per night.
 */
export function decideExtension(input: {
  requester: Actor
  stay: StayForChanges
  /** The day (YYYY-MM-DD) the next guest arrives in the unit, on or after this stay's departure, if one is booked. */
  nextArrivalDate: string | null
  /** The new departure date the guest asks for (YYYY-MM-DD), or null when they named none. */
  until: string | null
  now: Date
}): ExtensionDecision {
  const { stay } = input
  const who = guestBeforeCheckOut(input.requester, stay, input.now)
  if (who) return { do: 'refuse', reason: who }
  if (input.nextArrivalDate !== null && input.nextArrivalDate <= stay.departureDate) return { do: 'refuse', reason: 'unit_taken' }
  if (stay.nightlyRate === null || stay.nightlyRate <= 0) return { do: 'hand_over', reason: 'no_rate' }

  const longStayFrom = addDays(stay.arrivalDate, LONG_STAY_NIGHTS)
  const limits = [input.nextArrivalDate, stay.maxNights ? addDays(stay.arrivalDate, stay.maxNights) : null, longStayFrom].filter((d): d is string => d !== null)
  const freeUntil = limits.reduce((a, b) => (a < b ? a : b))
  if (freeUntil <= stay.departureDate) return { do: 'hand_over', reason: 'long_stay' }

  const offer = (because: 'no_date_asked' | 'asked_too_long' | 'not_later'): ExtensionDecision => ({
    do: 'offer',
    because,
    freeUntil,
    nights: nightsBetween(stay.departureDate, freeUntil),
    nightlyRate: stay.nightlyRate!,
    nextGuestArrives: freeUntil === input.nextArrivalDate,
  })
  if (input.until === null) return offer('no_date_asked')
  if (input.until <= stay.departureDate) return offer('not_later')
  if (input.until > freeUntil) {
    // Free in the calendar, but longer than a person lets the agent book.
    const free = input.nextArrivalDate === null || input.until <= input.nextArrivalDate
    return free && freeUntil === longStayFrom ? { do: 'hand_over', reason: 'long_stay' } : offer('asked_too_long')
  }
  const nights = nightsBetween(stay.departureDate, input.until)
  return { do: 'book', until: input.until, nights, priceEur: Math.round(nights * stay.nightlyRate * 100) / 100 }
}

/** Nights to book in another apartment, and what they cost at the booking's price per night. */
export type Elsewhere = { from: string; to: string; nights: number; priceEur: number }

/**
 * When the unit is not free for the nights the guest asked because the next
 * guest arrives, the extension is offered in another apartment (HOW_WE_WORK 3:
 * "If the flat is taken, it offers alternatives"). All the nights asked, from
 * the day the guest would have left, so they move once, after check-out. Only
 * when the guest named a date, the booking has a price per night, and the
 * whole stay stays within `LONG_STAY_NIGHTS` (longer needs a person). Null
 * otherwise: then the unit's own answer stands.
 */
export function extensionElsewhere(input: { decision: ExtensionDecision; stay: StayForChanges; until: string | null }): Elsewhere | null {
  const { decision, stay, until } = input
  if (until === null || until <= stay.departureDate) return null
  const nextGuestInTheWay =
    (decision.do === 'refuse' && decision.reason === 'unit_taken') || (decision.do === 'offer' && decision.because === 'asked_too_long' && decision.nextGuestArrives)
  if (!nextGuestInTheWay) return null
  if (stay.nightlyRate === null || stay.nightlyRate <= 0) return null
  if (nightsBetween(stay.arrivalDate, until) > LONG_STAY_NIGHTS) return null
  const nights = nightsBetween(stay.departureDate, until)
  return { from: stay.departureDate, to: until, nights, priceEur: Math.round(nights * stay.nightlyRate * 100) / 100 }
}
