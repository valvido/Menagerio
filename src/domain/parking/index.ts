// Parking: a garage space for the guest's car (data/HOW_WE_WORK.md, process 4).
// Pure: the stay, the unit's space, who else uses it and the time in; a
// decision out. Casework enforces it (the bookParking tool, a payment marked
// done, the timers). Words follow GLOSSARY.md.
//
// - Check the parking calendar. Full, or no space of ours: tell the guest and
//   name the nearest other place to park (never a bare no).
// - Free: hold it with the reservation number and send a payment link.
// - Paid: the hold becomes a booking, and only then does the guest learn how
//   to get into the garage. Not paid: one reminder, then the hold is released.
import type { Actor } from '../events/index.ts'
import { atBerlin, berlinDate } from '../time/index.ts'

/** The fee on the property and the extra on a booking: how Arbio names a bought garage space. */
export const GARAGE_FEE = 'Garage space'
/** How long the guest has to pay the link, at most. */
export const PAY_WITHIN_HOURS = 24
/** How long a hold lasts at least, also when the first night is about to start. */
export const MIN_HOLD_HOURS = 2
/** When a night's parking starts: the usual check-in time. A hold for a night never runs past it unless MIN_HOLD_HOURS says so. */
export const NIGHT_STARTS_AT = '15:00'

const HOUR_MS = 3_600_000

/** What the rules need to know about the stay. Dates are YYYY-MM-DD. */
export type ParkingStay = {
  reservationId: string
  /** Not cancelled, expired or no-show (GLOSSARY: current reservation). */
  current: boolean
  arrivalDate: string
  departureDate: string
}

/** The garage space that comes with the unit, as its profile names it, and what a night costs. */
export type ParkingSpace = { unitId: string; name: string; eurPerNight: number | null }

/** Nights from the first (`from`) to the morning after the last (`to`), YYYY-MM-DD. */
export type Nights = { from: string; to: string }

/** Another stay that uses the same space on some nights: a live hold, a booking, or an extra bought with the reservation. */
export type SpaceUse = Nights & { reservationId: string }

export type ParkingDecision =
  /** Not the signed-in guest of this reservation, the reservation is not current, or no night of the stay is left. */
  | { do: 'refuse'; reason: 'not_the_guest' | 'not_current' | 'stay_over' }
  /** This stay already has the space: held (waiting for the payment) or booked (paid). */
  | { do: 'already'; status: 'held' | 'booked' }
  /** No space of ours for this unit, or it is taken on some of the nights: the guest hears where else to park. */
  | { do: 'no_space'; reason: 'no_parking' | 'taken'; alternative: string | null }
  /** The space has no price per night: a person sets it up. */
  | { do: 'hand_over'; reason: 'no_price' }
  /** Free: the nights and the price, for the guest to say yes to. */
  | { do: 'offer'; space: string; nights: Nights; count: number; priceEur: number }
  /** The guest said yes to exactly this: hold it and send the payment link. */
  | { do: 'hold'; space: string; nights: Nights; count: number; priceEur: number; remindAt: Date; expiresAt: Date }

/** Nights from `from` to `to` (YYYY-MM-DD). */
export function nightCount(nights: Nights): number {
  return Math.round((Date.parse(`${nights.to}T12:00:00Z`) - Date.parse(`${nights.from}T12:00:00Z`)) / 86_400_000)
}

/** Whether two sets of nights share at least one night. */
export const overlaps = (a: Nights, b: Nights) => a.from < b.to && b.from < a.to

/** The nights of the stay still ahead: from today (or the arrival, if later) to the departure. Null when none is left. */
export function nightsLeft(stay: ParkingStay, now: Date): Nights | null {
  const today = berlinDate(now)
  const from = stay.arrivalDate > today ? stay.arrivalDate : today
  return from < stay.departureDate ? { from, to: stay.departureDate } : null
}

/**
 * How long a hold waits for the payment: `PAY_WITHIN_HOURS`, but not past the
 * start of the first night (the guest would arrive with nothing booked), and
 * never less than `MIN_HOLD_HOURS`. The reminder goes out halfway.
 */
export function holdTimes(now: Date, firstNight: string): { remindAt: Date; expiresAt: Date } {
  const nightStarts = atBerlin(firstNight, NIGHT_STARTS_AT).getTime()
  const latest = Math.min(now.getTime() + PAY_WITHIN_HOURS * HOUR_MS, nightStarts)
  const expiresAt = Math.max(latest, now.getTime() + MIN_HOLD_HOURS * HOUR_MS)
  return { remindAt: new Date(now.getTime() + (expiresAt - now.getTime()) / 2), expiresAt: new Date(expiresAt) }
}

/** What a hold waiting for its payment needs now: the reminder, the release, or nothing yet. Released before reminded when both are due. */
export function holdTimer(hold: { remindAt: Date; expiresAt: Date; reminded: boolean }, now: Date): 'remind' | 'release' | null {
  if (hold.expiresAt <= now) return 'release'
  if (!hold.reminded && hold.remindAt <= now) return 'remind'
  return null
}

/**
 * Where else to park, from the parking notes of the unit's building and
 * property (nearest first): a note of a place with no spaces of ours tells the
 * guest what they can do instead (street parking, a paid zone). A note about
 * our own garage is no alternative. Null when no note says.
 */
export function alternativeFrom(notes: { instructions: string | null; numberOfSpaces: number | null }[]): string | null {
  const note = notes.find((n) => n.numberOfSpaces === 0 && n.instructions && n.instructions.trim())
  return note ? note.instructions!.trim() : null
}

/**
 * May the guest have the garage space for the rest of their stay? Only the
 * signed-in guest of a current reservation with nights left. Only the unit's
 * own space, and only when nobody else holds or booked it on any of those
 * nights. The guest first gets the nights and the price; only a yes to exactly
 * that offer (`accepted`) holds it. A night costs the property's garage fee.
 */
export function decideParking(input: {
  requester: Actor
  stay: ParkingStay
  /** The unit's space, or null when it has none. */
  space: ParkingSpace | null
  /** Other stays using the space: live holds and bookings, and garage extras bought with a reservation. */
  uses: SpaceUse[]
  /** This stay's own live hold or booking of the space, if any. */
  own: 'held' | 'booked' | null
  /** Where else to park (alternativeFrom), for a guest who cannot have a space. */
  alternative: string | null
  /** The offer the guest said yes to, if they did. */
  accepted: (Nights & { priceEur: number }) | null
  now: Date
}): ParkingDecision {
  const { stay, space } = input
  if (input.requester.kind !== 'guest' || input.requester.reservationId !== stay.reservationId) return { do: 'refuse', reason: 'not_the_guest' }
  if (!stay.current) return { do: 'refuse', reason: 'not_current' }
  if (input.own) return { do: 'already', status: input.own }
  const nights = nightsLeft(stay, input.now)
  if (!nights) return { do: 'refuse', reason: 'stay_over' }
  if (!space) return { do: 'no_space', reason: 'no_parking', alternative: input.alternative }
  if (input.uses.some((u) => u.reservationId !== stay.reservationId && overlaps(u, nights))) {
    return { do: 'no_space', reason: 'taken', alternative: input.alternative }
  }
  if (space.eurPerNight === null || !(space.eurPerNight > 0)) return { do: 'hand_over', reason: 'no_price' }

  const count = nightCount(nights)
  const priceEur = Math.round(count * space.eurPerNight * 100) / 100
  const a = input.accepted
  if (a && a.from === nights.from && a.to === nights.to && a.priceEur === priceEur) {
    return { do: 'hold', space: space.name, nights, count, priceEur, ...holdTimes(input.now, nights.from) }
  }
  return { do: 'offer', space: space.name, nights, count, priceEur }
}
