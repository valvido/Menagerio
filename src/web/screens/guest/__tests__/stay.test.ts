import { describe, expect, it } from 'vitest'
import type { GuestStay } from '../../../../domain/stay.ts'
import { nextChangeAt, phaseLabel, sharedCode, whenLabel } from '../stay.ts'

const step = (name: string, code: string | null, takesCode = true) => ({ name, description: null, instructions: [], code, takesCode, lockId: null })

function stay(overrides: Partial<GuestStay> = {}): GuestStay {
  return {
    reservationId: 'rsv-198d6c3f0eda',
    bookingCode: '5173388875',
    guestFirstName: 'Daniel',
    apartment: { listingId: 'LST-7301', name: 'Lindenhof Studio 11', headline: null, address: null, city: 'Berlin', whereInBuilding: null },
    checkInAt: '2026-11-28T14:00:00.000Z',
    checkOutAt: '2026-12-01T10:00:00.000Z',
    nights: 3,
    phase: 'before',
    night: null,
    wifi: null,
    checkInSteps: [step('Courtyard gate', null), step('Front building door', null), step('Apartment door', null)],
    codes: { validFrom: '2026-11-28T14:00:00.000Z', validUntil: '2026-12-01T10:00:00.000Z', shown: false },
    checkOut: { instructions: [] },
    faqs: [],
    asOf: '2026-11-28T09:00:00.000Z',
    ...overrides,
  }
}

describe('how the stay reads', () => {
  it.each([
    ['on arrival day, before check-in', stay(), 'Check-in today, 15:00'],
    ['the day before', stay({ asOf: '2026-11-27T18:00:00.000Z' }), 'Check-in tomorrow, 15:00'],
    ['earlier', stay({ asOf: '2026-11-20T18:00:00.000Z' }), 'Check-in Sat 28 Nov, 15:00'],
    ['during the stay', stay({ phase: 'during', night: 2 }), 'Night 2 of 3'],
    ['after check-out', stay({ phase: 'after' }), 'Checked out · thanks for staying'],
  ])('%s', (_, s, label) => {
    expect(phaseLabel(s)).toBe(label)
  })

  it('"today" is the day in Berlin, also late at night in UTC', () => {
    expect(whenLabel('2026-11-28T23:30:00.000Z', '2026-11-28T23:10:00.000Z')).toBe('today, 00:30')
  })

  it.each([
    ['one personal code for every door', [step('Gate', '833445'), step('Door', '833445'), step('Wifi', null, false)], '833445'],
    ['different codes per door', [step('Gate', '1111'), step('Door', '2222')], null],
    ['no codes yet', [step('Gate', null), step('Door', null)], null],
    ['one door without its code yet', [step('Gate', '833445'), step('Door', null)], null],
  ])('a single door code: %s', (_, steps, code) => {
    expect(sharedCode(stay({ checkInSteps: steps }))).toBe(code)
  })

  it.each([
    ['before check-in, the codes start next', stay(), '2026-11-28T14:00:00.000Z'],
    ['in the middle of the stay, nothing is due within a day', stay({ asOf: '2026-11-29T12:00:00.000Z' }), null],
    ['on the last evening, the codes end next', stay({ asOf: '2026-11-30T20:00:00.000Z' }), '2026-12-01T10:00:00.000Z'],
  ])('reloads when something changes on its own: %s', (_, s, at) => {
    expect(nextChangeAt(s)).toBe(at)
  })
})
