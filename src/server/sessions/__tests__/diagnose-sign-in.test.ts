import { describe, expect, it } from 'vitest'
import { SNAPSHOT } from '../../clock/index.ts'
import { diagnoseSignIn, type ReservationForSignIn } from '../index.ts'

// Why a booking code and last name do not sign in, for Guest Communication.

const reservation = (over: Partial<ReservationForSignIn>): ReservationForSignIn => ({
  resource_id: 'rsv-0ka',
  channel_reservation_id: '5173388875',
  lifecycle_state: 'pre_checkin',
  departure_date: '2026-12-01',
  guest_last_name: 'Okafor',
  ...over,
})

const diagnose = (rows: ReservationForSignIn[], bookingCode: string | undefined, lastName: string | undefined) =>
  diagnoseSignIn(rows, { bookingCode, lastName }, SNAPSHOT)

describe('why sign-in did not work', () => {
  it.each([
    ['code and name match a current stay', [reservation({})], '5173 388 875', 'okafor', { check: 'matches', reservationId: 'rsv-0ka' }],
    ['no booking code given', [reservation({})], undefined, 'Okafor', { check: 'no_booking_code' }],
    ['a blank booking code', [reservation({})], '  ', 'Okafor', { check: 'no_booking_code' }],
    ['no booking has the code', [reservation({ channel_reservation_id: '1111111111' })], '5173388875', 'Okafor', { check: 'code_not_found' }],
    ['the code is current but the name differs', [reservation({})], '5173388875', 'Okafur', { check: 'name_differs', reservationId: 'rsv-0ka' }],
    ['the code is current and no name was given', [reservation({})], '5173388875', undefined, { check: 'name_differs', reservationId: 'rsv-0ka' }],
    ['the stay is over', [reservation({ lifecycle_state: 'completed', departure_date: '2026-11-09' })], '5173388875', 'Okafor', { check: 'stay_not_current', reservationId: 'rsv-0ka' }],
    ['the booking is cancelled', [reservation({ lifecycle_state: 'cancelled', departure_date: '2026-12-09' })], '5173388875', 'Okafor', { check: 'stay_not_current', reservationId: 'rsv-0ka' }],
  ] as const)('%s', (_, rows, code, name, expected) => {
    expect(diagnose([...rows], code, name)).toEqual(expected)
  })

  it('a current booking under another name wins over an old one under this name', () => {
    const old = reservation({ resource_id: 'rsv-01d', lifecycle_state: 'completed', departure_date: '2026-10-01' })
    const now = reservation({ resource_id: 'rsv-0e3', guest_last_name: 'Lund' })
    expect(diagnose([old, now], '5173388875', 'Okafor')).toEqual({ check: 'name_differs', reservationId: 'rsv-0e3' })
  })
})
