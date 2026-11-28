import { berlinDate } from '../../clock/index.ts'

/** The reservation fields guest sign-in needs. */
export type ReservationForSignIn = {
  resource_id: string
  channel_reservation_id: string
  lifecycle_state: string
  departure_date: string
  guest_last_name: string
}

export const NOT_CURRENT_STATES = ['cancelled', 'expired', 'no_show'] as const

/**
 * GLOSSARY "Current reservation": not cancelled, expired or no-show, and the
 * departure date is today or later, today being the date in Berlin.
 */
export function isCurrent(reservation: ReservationForSignIn, today: string): boolean {
  return (
    !(NOT_CURRENT_STATES as readonly string[]).includes(reservation.lifecycle_state) &&
    reservation.departure_date >= today
  )
}

/**
 * Booking codes compare without case, spaces or hyphens: "hm93tzxqf8",
 * "HM93 TZX QF8" and "DIR 90257" match "HM93TZXQF8" and "DIR-90257".
 */
export function normalizeBookingCode(code: string): string {
  return code.toUpperCase().replace(BOOKING_CODE_SEPARATORS, '')
}

const BOOKING_CODE_SEPARATORS = /[\s\-–—_.]/g

/**
 * A case-insensitive Postgres regex for the stored booking codes that
 * normalize to the same code as `code`, so the database hands back only those
 * rows instead of every current reservation. Null when no stored code can
 * match (stored codes are letters, digits and separators).
 */
export function bookingCodePattern(code: string): string | null {
  const normalized = normalizeBookingCode(code)
  if (!/^[A-Z0-9]+$/.test(normalized)) return null
  return `^${[...normalized].join('[-–—_.[:space:]]*')}$`
}

// Letters NFKD does not split into a base letter and a mark.
const FOLD: Record<string, string> = {
  ß: 'ss', ł: 'l', đ: 'd', ð: 'd', ø: 'o', æ: 'ae', œ: 'oe', þ: 'th', ı: 'i', ħ: 'h',
}

/**
 * Last names compare without case, accents, spaces, hyphens or apostrophes:
 * "sahin" matches "Şahin", "wisniewska" matches "Wiśniewska",
 * "van der berg" matches "Van der Berg" and "O'Neil" matches "ONeil".
 */
export function normalizeLastName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[ßłđðøæœþıħ]/g, (c) => FOLD[c])
    .replace(/[^\p{L}\p{N}]/gu, '')
}

/**
 * The current reservation whose booking code and guest last name match, or
 * null. When several match (the same code reused across channels), the one
 * that ends first wins: that is the stay happening now.
 */
export function findGuestReservation(
  reservations: readonly ReservationForSignIn[],
  input: { bookingCode: string; lastName: string },
  now: Date,
): string | null {
  const code = normalizeBookingCode(input.bookingCode)
  const name = normalizeLastName(input.lastName)
  if (!code || !name) return null
  const today = berlinDate(now)
  const matches = reservations
    .filter(
      (r) =>
        isCurrent(r, today) &&
        normalizeBookingCode(r.channel_reservation_id) === code &&
        normalizeLastName(r.guest_last_name) === name,
    )
    .sort((a, b) => a.departure_date.localeCompare(b.departure_date))
  return matches[0]?.resource_id ?? null
}

/** Why a booking code and last name do not sign in, for Guest Communication. Never shown to the person who typed them. */
export type SignInDiagnosis =
  | { check: 'matches'; reservationId: string }
  | { check: 'no_booking_code' | 'code_not_found' }
  | { check: 'name_differs' | 'stay_not_current'; reservationId: string }

/**
 * Checks a booking code and last name against every reservation with that
 * code, current or not: a current match, then a current booking under another
 * last name, then a booking whose stay is not current (cancelled, expired, a
 * no-show, or over). Of several bookings the one that ends last wins.
 */
export function diagnoseSignIn(
  reservations: readonly ReservationForSignIn[],
  input: { bookingCode?: string; lastName?: string },
  now: Date,
): SignInDiagnosis {
  const code = normalizeBookingCode(input.bookingCode ?? '')
  if (!code) return { check: 'no_booking_code' }
  const today = berlinDate(now)
  const name = normalizeLastName(input.lastName ?? '')
  const withCode = reservations
    .filter((r) => normalizeBookingCode(r.channel_reservation_id) === code)
    .sort((a, b) => b.departure_date.localeCompare(a.departure_date))
  const current = withCode.filter((r) => isCurrent(r, today))
  const match = name ? findGuestReservation(current, { bookingCode: code, lastName: name }, now) : null
  if (match) return { check: 'matches', reservationId: match }
  if (current[0]) return { check: 'name_differs', reservationId: current[0].resource_id }
  if (withCode[0]) return { check: 'stay_not_current', reservationId: withCode[0].resource_id }
  return { check: 'code_not_found' }
}
