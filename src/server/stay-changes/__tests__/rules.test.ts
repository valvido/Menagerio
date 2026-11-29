import { describe, expect, it } from 'vitest'
import type { Actor } from '../../../domain/events/index.ts'
import { decideExtension, decideLateCheckOut, extensionElsewhere, LATE_CHECK_OUT_EUR_PER_HOUR, type StayForChanges } from '../index.ts'

// The rules for changing a stay without a person (data/HOW_WE_WORK.md,
// processes 1 and 3): Camille's stay in Lindenhof Garden Flat 02, 26 Nov to
// Wed 2 Dec, check-out 11:00, 139 a night.

const CAMILLE = 'rsv-02979f46a940'
const STAY: StayForChanges = {
  reservationId: CAMILLE,
  current: true,
  arrivalDate: '2026-11-26',
  departureDate: '2026-12-02',
  checkOutTime: '11:00',
  checkOutAt: new Date('2026-12-02T11:00:00+01:00'),
  nightlyRate: 139,
  maxNights: 90,
}
const SATURDAY = new Date('2026-11-28T10:20:00+01:00')
const camille: Actor = { kind: 'guest', reservationId: CAMILLE }
const otherGuest: Actor = { kind: 'guest', reservationId: 'rsv-3eeb36b503f1' }
const colleague: Actor = { kind: 'colleague', personId: '919ae209cf23eb045146fd17', teamId: '6213096e4461829f8814e3d4', role: 'admin' }
const eur = (hours: number) => hours * LATE_CHECK_OUT_EUR_PER_HOUR

const lateCheckOut = (overrides: Partial<Parameters<typeof decideLateCheckOut>[0]> = {}) =>
  decideLateCheckOut({ requester: camille, stay: STAY, alreadyBooked: false, nextCheckInTime: '15:00', until: null, now: SATURDAY, ...overrides })

describe('checking out later', () => {
  it.each([
    ['no time named, a guest arrives at 15:00: two hours are offered', {}, { do: 'offer', because: 'no_time_asked', until: '13:00', hours: 2, priceEur: eur(2), nextGuestArrives: true }],
    ['no time named, nobody arrives that day: the afternoon is offered', { nextCheckInTime: null }, { do: 'offer', because: 'no_time_asked', until: '15:00', hours: 4, priceEur: eur(4), nextGuestArrives: false }],
    ['one hour later', { until: '12:00' }, { do: 'book', until: '12:00', hours: 1, priceEur: eur(1) }],
    ['a started hour counts as an hour', { until: '12:30' }, { do: 'book', until: '12:30', hours: 2, priceEur: eur(2) }],
    ['two hours later, the most when a guest arrives', { until: '13:00' }, { do: 'book', until: '13:00', hours: 2, priceEur: eur(2) }],
    ['later than two hours when a guest arrives', { until: '14:00' }, { do: 'offer', because: 'asked_too_late', until: '13:00', hours: 2, priceEur: eur(2), nextGuestArrives: true }],
    ['into the afternoon when nobody arrives', { until: '14:00', nextCheckInTime: null }, { do: 'book', until: '14:00', hours: 3, priceEur: eur(3) }],
    ['later than the afternoon limit', { until: '16:00', nextCheckInTime: null }, { do: 'offer', because: 'asked_too_late', until: '15:00', hours: 4, priceEur: eur(4), nextGuestArrives: false }],
    ['a time that is not later than check-out', { until: '10:00' }, { do: 'offer', because: 'not_later', until: '13:00', hours: 2, priceEur: eur(2), nextGuestArrives: true }],
    ['the next guest checks in at 14:00: the cleaner keeps two hours', { nextCheckInTime: '14:00' }, { do: 'offer', because: 'no_time_asked', until: '12:00', hours: 1, priceEur: eur(1), nextGuestArrives: true }],
    ['the next guest checks in at 13:00: no room for any', { nextCheckInTime: '13:00', until: '12:00' }, { do: 'refuse', reason: 'no_room' }],
    ['a late check-out is already booked', { alreadyBooked: true, until: '12:00' }, { do: 'refuse', reason: 'already_booked' }],
    ['another guest', { requester: otherGuest, until: '12:00' }, { do: 'refuse', reason: 'not_the_guest' }],
    ['a colleague is not the guest the rule is for', { requester: colleague, until: '12:00' }, { do: 'refuse', reason: 'not_the_guest' }],
    ['a cancelled reservation', { stay: { ...STAY, current: false }, until: '12:00' }, { do: 'refuse', reason: 'not_current' }],
    ['a minute before check-out', { until: '12:00', now: new Date('2026-12-02T10:59:00+01:00') }, { do: 'book', until: '12:00', hours: 1, priceEur: eur(1) }],
    ['at check-out time it is too late to ask', { until: '12:00', now: STAY.checkOutAt }, { do: 'refuse', reason: 'stay_over' }],
  ])('%s', (_, overrides, expected) => {
    expect(lateCheckOut(overrides)).toEqual(expected)
  })
})

const extension = (overrides: Partial<Parameters<typeof decideExtension>[0]> = {}) =>
  decideExtension({ requester: camille, stay: STAY, nextArrivalDate: '2026-12-03', until: null, now: SATURDAY, ...overrides })

describe('staying longer', () => {
  it.each([
    ['no date named: free until the next guest arrives', {}, { do: 'offer', because: 'no_date_asked', freeUntil: '2026-12-03', nights: 1, nightlyRate: 139, nextGuestArrives: true }],
    ['the one free night', { until: '2026-12-03' }, { do: 'book', until: '2026-12-03', nights: 1, priceEur: 139 }],
    ['past the next guest\'s arrival', { until: '2026-12-05' }, { do: 'offer', because: 'asked_too_long', freeUntil: '2026-12-03', nights: 1, nightlyRate: 139, nextGuestArrives: true }],
    ['the next guest arrives the day this one leaves', { nextArrivalDate: '2026-12-02', until: '2026-12-03' }, { do: 'refuse', reason: 'unit_taken' }],
    ['nobody is booked after: free up to 30 nights in all', { nextArrivalDate: null }, { do: 'offer', because: 'no_date_asked', freeUntil: '2026-12-26', nights: 24, nightlyRate: 139, nextGuestArrives: false }],
    ['a week more in a free unit', { nextArrivalDate: null, until: '2026-12-09' }, { do: 'book', until: '2026-12-09', nights: 7, priceEur: 973 }],
    ['exactly 30 nights in all', { nextArrivalDate: null, until: '2026-12-26' }, { do: 'book', until: '2026-12-26', nights: 24, priceEur: 3336 }],
    ['more than 30 nights in all in a free unit: a person decides', { nextArrivalDate: null, until: '2026-12-27' }, { do: 'hand_over', reason: 'long_stay' }],
    ['more than 30 nights, and the unit is not free that long either', { nextArrivalDate: '2026-12-28', until: '2026-12-30' }, { do: 'offer', because: 'asked_too_long', freeUntil: '2026-12-26', nights: 24, nightlyRate: 139, nextGuestArrives: false }],
    ['a stay that already has 30 nights', { stay: { ...STAY, arrivalDate: '2026-11-02' }, nextArrivalDate: null, until: '2026-12-03' }, { do: 'hand_over', reason: 'long_stay' }],
    ['the unit takes 7 nights at most', { stay: { ...STAY, maxNights: 7 }, nextArrivalDate: null, until: '2026-12-05' }, { do: 'offer', because: 'asked_too_long', freeUntil: '2026-12-03', nights: 1, nightlyRate: 139, nextGuestArrives: false }],
    ['a date that is not later than the departure', { until: '2026-12-02' }, { do: 'offer', because: 'not_later', freeUntil: '2026-12-03', nights: 1, nightlyRate: 139, nextGuestArrives: true }],
    ['the booking names no price per night: a person decides', { stay: { ...STAY, nightlyRate: null }, until: '2026-12-03' }, { do: 'hand_over', reason: 'no_rate' }],
    ['cents are kept', { stay: { ...STAY, nightlyRate: 89.35 }, nextArrivalDate: null, until: '2026-12-05' }, { do: 'book', until: '2026-12-05', nights: 3, priceEur: 268.05 }],
    ['another guest', { requester: otherGuest, until: '2026-12-03' }, { do: 'refuse', reason: 'not_the_guest' }],
    ['a cancelled reservation', { stay: { ...STAY, current: false }, until: '2026-12-03' }, { do: 'refuse', reason: 'not_current' }],
    ['after check-out it is too late to ask', { until: '2026-12-03', now: new Date('2026-12-02T11:00:00+01:00') }, { do: 'refuse', reason: 'stay_over' }],
  ])('%s', (_, overrides, expected) => {
    expect(extension(overrides)).toEqual(expected)
  })
})

describe('staying longer in another apartment', () => {
  const elsewhere = (overrides: Partial<Parameters<typeof decideExtension>[0]> = {}) => {
    const input = { requester: camille, stay: STAY, nextArrivalDate: '2026-12-03', until: null, now: SATURDAY, ...overrides }
    return extensionElsewhere({ decision: decideExtension(input), stay: input.stay, until: input.until })
  }

  it.each([
    ['the next guest arrives before the date asked: all the nights asked, from the day the guest would leave', { until: '2026-12-05' }, { from: '2026-12-02', to: '2026-12-05', nights: 3, priceEur: 417 }],
    ['the next guest arrives the day this one leaves', { nextArrivalDate: '2026-12-02', until: '2026-12-04' }, { from: '2026-12-02', to: '2026-12-04', nights: 2, priceEur: 278 }],
    ['the unit is free for the date asked: it stays in the unit', { until: '2026-12-03' }, null],
    ['no date named: nothing to look for yet', {}, null],
    ['the unit takes no longer stays, nobody arrives: not a reason to move', { stay: { ...STAY, maxNights: 7 }, nextArrivalDate: null, until: '2026-12-05' }, null],
    ['more than 30 nights in all: a person sets it up', { nextArrivalDate: '2026-12-03', until: '2026-12-30' }, null],
    ['a booking with no price per night: a person sets it up', { stay: { ...STAY, nightlyRate: null }, nextArrivalDate: '2026-12-02', until: '2026-12-04' }, null],
    ['another guest asking', { requester: otherGuest, until: '2026-12-05' }, null],
  ])('%s', (_, overrides, expected) => {
    expect(elsewhere(overrides)).toEqual(expected)
  })
})
