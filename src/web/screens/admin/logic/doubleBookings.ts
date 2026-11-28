// Proactive double-booking alerts for Admin Overview (HOW_WE_WORK §10 step 1):
// reuses src/domain/calendar's clash rules so Guest Communication and Guest
// Experience see paid overlaps before automatic check-in guides go out.
import { addDays, channelName, doubleBookings, findClashes, type CalendarBooking } from '../../../../domain/calendar'
import { berlinDate } from '../../../../domain/time'

export type UpcomingReservationRow = {
  resource_id: string
  unit_resource_id: string
  guest_full_name: string
  channel_name: string
  arrival_date: string
  departure_date: string
  lifecycle_state: string
  payment_state: string
  doc?: unknown
}

export type DoubleBookingAlert = {
  id: string
  unitId: string
  unitName: string
  nightsFrom: string
  nightsTo: string
  /** Automatic check-in guide goes out two days before the earlier arrival (GLOSSARY.md). */
  guideDay: string
  bookings: { reservationId: string; guestName: string; channelLabel: string; arrival: string; departure: string }[]
  movesGuestName: string
}

const DATE = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' })
export const shortDay = (date: string) => DATE.format(new Date(`${date}T12:00:00Z`))

function toBooking(r: UpcomingReservationRow): CalendarBooking {
  const doc = (r.doc && typeof r.doc === 'object' ? r.doc : {}) as Record<string, unknown>
  return {
    reservationId: r.resource_id,
    unitId: r.unit_resource_id,
    guestName: r.guest_full_name,
    channel: r.channel_name,
    arrival: r.arrival_date,
    departure: r.departure_date,
    lifecycleState: r.lifecycle_state,
    paymentState: r.payment_state,
    createdAt: typeof doc.reservationCreatedAt === 'string' ? doc.reservationCreatedAt : null,
    guests: 1,
    nightlyRate: 0,
    totalPaid: 0,
  }
}

/** Paid overlapping bookings starting within the next week, sorted soonest first. */
export function upcomingDoubleBookings(
  reservations: readonly UpcomingReservationRow[],
  unitNames: ReadonlyMap<string, string>,
  now: Date,
): DoubleBookingAlert[] {
  const today = berlinDate(now)
  const clashes = doubleBookings(findClashes(reservations.map(toBooking), today), today)
  return clashes.map((clash) => {
    const [first, second] = clash.bookings
    const earlierArrival = first.arrival < second.arrival ? first.arrival : second.arrival
    return {
      id: `${clash.unitId}:${first.reservationId}:${second.reservationId}`,
      unitId: clash.unitId,
      unitName: unitNames.get(clash.unitId) ?? clash.unitId,
      nightsFrom: clash.nights.from,
      nightsTo: clash.nights.to,
      guideDay: addDays(earlierArrival, -2),
      bookings: [first, second].map((b) => ({
        reservationId: b.reservationId,
        guestName: b.guestName,
        channelLabel: channelName(b.channel),
        arrival: b.arrival,
        departure: b.departure,
      })),
      movesGuestName: clash.moves.guestName,
    }
  })
}

/** "4–6 Dec", or "30 Nov–2 Dec" across a month. */
export function nightsRange(from: string, to: string): string {
  const [a, b] = [shortDay(from), shortDay(to)]
  const [dayA, monthA] = a.split(' ')
  return monthA === b.split(' ')[1] ? `${dayA}–${b}` : `${a}–${b}`
}

/** The banner's sentence: who both paid, who moves, and by when Central Ops must hold a replacement. */
export function doubleBookingLine(a: DoubleBookingAlert): string {
  const both = a.bookings.map((b) => `${b.guestName} (${b.channelLabel})`).join(' and ')
  return `${both} both paid. ${a.movesGuestName} moves. The check-in guide goes out ${shortDay(a.guideDay)}, so Central Ops must hold a replacement first.`
}
