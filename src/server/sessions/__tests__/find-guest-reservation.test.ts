import { describe, expect, it } from 'vitest'
import { SNAPSHOT } from '../../clock/index.ts'
import { findGuestReservation, type ReservationForSignIn } from '../index.ts'

const reservation = (over: Partial<ReservationForSignIn>): ReservationForSignIn => ({
  resource_id: 'rsv-okafor',
  channel_reservation_id: '5173388875',
  lifecycle_state: 'pre_checkin',
  departure_date: '2026-12-01',
  guest_last_name: 'Okafor',
  ...over,
})

const find = (rows: ReservationForSignIn[], bookingCode: string, lastName: string, now = SNAPSHOT) =>
  findGuestReservation(rows, { bookingCode, lastName }, now)

describe('which reservations are current', () => {
  it.each([
    ['booked', 'booked', '2026-12-01', 'rsv-okafor'],
    ['confirmed, before arrival', 'confirmed', '2026-12-10', 'rsv-okafor'],
    ['pre check-in', 'pre_checkin', '2026-12-01', 'rsv-okafor'],
    ['during the stay', 'during_stay', '2026-12-01', 'rsv-okafor'],
    ['departing today', 'during_stay', '2026-11-28', 'rsv-okafor'],
    ['departed yesterday', 'post_checkout', '2026-11-27', null],
    ['completed', 'completed', '2026-11-26', null],
    ['cancelled, even with a future departure', 'cancelled', '2026-12-09', null],
    ['expired', 'expired', '2026-12-09', null],
    ['no-show', 'no_show', '2026-12-09', null],
  ])('a reservation that is %s', (_, lifecycle_state, departure_date, expected) => {
    expect(find([reservation({ lifecycle_state, departure_date })], '5173388875', 'Okafor')).toBe(expected)
  })

  it('today is the date in Berlin, so a stay departing on the 28th is over at 00:30 on the 29th in Berlin', () => {
    const rows = [reservation({ departure_date: '2026-11-28' })]
    expect([
      find(rows, '5173388875', 'Okafor', new Date('2026-11-28T22:59:00Z')),
      find(rows, '5173388875', 'Okafor', new Date('2026-11-28T23:30:00Z')),
    ]).toEqual(['rsv-okafor', null])
  })
})

describe('matching booking code and last name', () => {
  it.each([
    ['exact', '5173388875', 'Okafor', 'rsv-okafor'],
    ['last name in any case, with spaces around', '5173388875', '  OKAFOR ', 'rsv-okafor'],
    ['wrong last name', '5173388875', 'Okafo', null],
    ['full name instead of last name', '5173388875', 'Daniel Okafor', null],
    ['wrong booking code', '5173388876', 'Okafor', null],
    ['empty booking code', '', 'Okafor', null],
    ['empty last name', '5173388875', '', null],
    ['only punctuation as last name', '5173388875', " -' ", null],
  ])('%s', (_, code, name, expected) => {
    expect(find([reservation({})], code, name)).toBe(expected)
  })

  it.each([
    ['Şahin', 'sahin'],
    ['Wiśniewska', 'WISNIEWSKA'],
    ['Krüger', 'kruger'],
    ['Yılmaz', 'yilmaz'],
    ['Małecki', 'malecki'],
    ['Strauß', 'Strauss'],
    ['Van der Berg', 'vanderberg'],
    ["O'Neil", 'ONeil'],
    ['Smith-Jones', 'smith jones'],
  ])('%s matches when typed as "%s"', (stored, typed) => {
    expect(find([reservation({ guest_last_name: stored })], '5173388875', typed)).toBe('rsv-okafor')
  })

  it.each([
    ['HM93TZXQF8', 'hm93tzxqf8'],
    ['HM93TZXQF8', ' HM93 TZX QF8 '],
    ['DIR-90257', 'DIR90257'],
    ['DIR-90257', 'dir 90257'],
    ['HA-6R2YCC', 'ha-6r2ycc'],
  ])('booking code %s matches when typed as "%s"', (stored, typed) => {
    expect(find([reservation({ channel_reservation_id: stored })], typed, 'Okafor')).toBe('rsv-okafor')
  })

  it('a booking code shared by two current stays picks the one that ends first', () => {
    const rows = [
      reservation({ resource_id: 'rsv-later', departure_date: '2026-12-20' }),
      reservation({ resource_id: 'rsv-now', departure_date: '2026-12-01' }),
    ]
    expect(find(rows, '5173388875', 'Okafor')).toBe('rsv-now')
  })

  it('a cancelled stay with the same code does not hide the current one', () => {
    const rows = [
      reservation({ resource_id: 'rsv-cancelled', lifecycle_state: 'cancelled', departure_date: '2026-11-30' }),
      reservation({ resource_id: 'rsv-now', departure_date: '2026-12-01' }),
    ]
    expect(find(rows, '5173388875', 'Okafor')).toBe('rsv-now')
  })
})
