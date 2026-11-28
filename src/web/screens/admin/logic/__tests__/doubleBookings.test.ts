import { describe, expect, it } from 'vitest'
import { upcomingDoubleBookings, type UpcomingReservationRow } from '../doubleBookings'

const NOW = new Date('2026-11-28T10:00:00+01:00')
const UNITS = new Map([['unt-work', 'Kanalblick Work and Stay']])

const row = (id: string, guest: string, channel: string, arrival: string, departure: string, extra: Partial<UpcomingReservationRow> = {}): UpcomingReservationRow => ({
  resource_id: id,
  unit_resource_id: 'unt-work',
  guest_full_name: guest,
  channel_name: channel,
  arrival_date: arrival,
  departure_date: departure,
  lifecycle_state: 'confirmed',
  payment_state: 'paid',
  doc: { reservationCreatedAt: '2026-11-12T03:18:00+01:00' },
  ...extra,
})

describe('upcoming double bookings for Admin Overview', () => {
  it('flags Kanalblick 1.2 (Kline vs. Tanaka) with who moves and when the check-in guide goes out', () => {
    const henrik = row('rsv-henrik', 'Henrik Lund', 'direct', '2026-11-21', '2026-12-03', { lifecycle_state: 'during_stay' })
    const mei = row('rsv-mei', 'Mei Tanaka', 'airbnbOfficial', '2026-12-04', '2026-12-07')
    const robert = row('rsv-robert', 'Robert Kline', 'expedia', '2026-12-03', '2026-12-06', { doc: { reservationCreatedAt: '2026-11-26T22:14:00+01:00' } })

    const alerts = upcomingDoubleBookings([henrik, robert, mei], UNITS, NOW)
    expect(alerts).toEqual([
      {
        id: 'unt-work:rsv-mei:rsv-robert',
        unitId: 'unt-work',
        unitName: 'Kanalblick Work and Stay',
        nightsFrom: '2026-12-04',
        nightsTo: '2026-12-06',
        guideDay: '2026-12-01',
        bookings: [
          { reservationId: 'rsv-mei', guestName: 'Mei Tanaka', channelLabel: 'Airbnb', arrival: '2026-12-04', departure: '2026-12-07' },
          { reservationId: 'rsv-robert', guestName: 'Robert Kline', channelLabel: 'Expedia', arrival: '2026-12-03', departure: '2026-12-06' },
        ],
        movesGuestName: 'Robert Kline',
      },
    ])
  })

  it('returns nothing when there are no paid clashes this week', () => {
    const a = row('rsv-a', 'A', 'direct', '2026-12-01', '2026-12-03')
    const b = row('rsv-b', 'B', 'expedia', '2026-12-03', '2026-12-06')
    const unpaid = row('rsv-c', 'C', 'bookingcom', '2026-12-04', '2026-12-06', { payment_state: 'awaiting_charge' })
    expect(upcomingDoubleBookings([a, b, unpaid], UNITS, NOW)).toEqual([])
  })
})
