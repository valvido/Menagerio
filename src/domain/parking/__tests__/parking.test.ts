import { describe, expect, it } from 'vitest'
import type { Actor } from '../../events/index.ts'
import {
  alternativeFrom,
  decideParking,
  holdTimer,
  holdTimes,
  MIN_HOLD_HOURS,
  nightsLeft,
  PAY_WITHIN_HOURS,
  type ParkingSpace,
  type ParkingStay,
  type SpaceUse,
} from '../index.ts'

// Carlos in Kanalblick Loft 4.1 (S05): Sat 28 Nov to Wed 2 Dec, garage space
// no. 17 at 15 € a night. Laura in Hofgarten Top 3 (S14): no space of ours.

const CARLOS: ParkingStay = { reservationId: 'rsv-carlos', current: true, arrivalDate: '2026-11-28', departureDate: '2026-12-02' }
const SPACE_17: ParkingSpace = { unitId: 'unt-loft', name: 'Garage space no. 17', eurPerNight: 15 }
const STREET = 'No parking on site. Street parking with paid zone (Parkzone 50) Mon to Sat 9 to 20.'
const carlos: Actor = { kind: 'guest', reservationId: 'rsv-carlos' }
/** Saturday 28 November, Berlin time. */
const sat = (time: string) => new Date(`2026-11-28T${time}:00+01:00`)

const decide = (over: Partial<Parameters<typeof decideParking>[0]> = {}) =>
  decideParking({ requester: carlos, stay: CARLOS, space: SPACE_17, uses: [], own: null, alternative: null, accepted: null, now: sat('10:20'), ...over })

const ALL_NIGHTS = { from: '2026-11-28', to: '2026-12-02' }

describe('who may ask for the garage space', () => {
  it.each([
    ['another guest', { requester: { kind: 'guest', reservationId: 'rsv-other' } as Actor }, { do: 'refuse', reason: 'not_the_guest' }],
    ['a colleague', { requester: { kind: 'colleague', personId: 'p', teamId: 't', role: 'admin' } as Actor }, { do: 'refuse', reason: 'not_the_guest' }],
    ['a cancelled reservation', { stay: { ...CARLOS, current: false } }, { do: 'refuse', reason: 'not_current' }],
    ['on the departure day, no night is left', { now: new Date('2026-12-02T09:00:00+01:00') }, { do: 'refuse', reason: 'stay_over' }],
    ['after the stay', { now: new Date('2026-12-05T09:00:00+01:00') }, { do: 'refuse', reason: 'stay_over' }],
  ])('%s is refused', (_, over, expected) => {
    expect(decide(over)).toEqual(expected)
  })
})

describe('checking the parking calendar', () => {
  it('a free space is offered for every night left, at the fee per night, and nothing is held yet', () => {
    expect(decide()).toEqual({ do: 'offer', space: 'Garage space no. 17', nights: ALL_NIGHTS, count: 4, priceEur: 60 })
  })

  it('a guest already staying is offered only the nights from today', () => {
    expect(decide({ now: new Date('2026-11-30T11:00:00+01:00') })).toEqual({
      do: 'offer',
      space: 'Garage space no. 17',
      nights: { from: '2026-11-30', to: '2026-12-02' },
      count: 2,
      priceEur: 30,
    })
  })

  it('a unit without a space of ours gets no space, with the alternative named', () => {
    expect(decide({ space: null, alternative: STREET })).toEqual({ do: 'no_space', reason: 'no_parking', alternative: STREET })
  })

  it.each([
    ['held or booked by another stay on one of the nights', [{ reservationId: 'rsv-other', from: '2026-12-01', to: '2026-12-04' }], { do: 'no_space', reason: 'taken', alternative: null }],
    ['used by another stay that ends the day this one starts', [{ reservationId: 'rsv-other', from: '2026-11-24', to: '2026-11-28' }], 'offer'],
    ['used by another stay that starts the day this one ends', [{ reservationId: 'rsv-other', from: '2026-12-02', to: '2026-12-05' }], 'offer'],
    ['its own earlier use does not count against it', [{ reservationId: 'rsv-carlos', from: '2026-11-28', to: '2026-12-02' }], 'offer'],
  ])('a space %s', (_, uses, expected) => {
    const decision = decide({ uses: uses as SpaceUse[] })
    expect(typeof expected === 'string' ? decision.do : decision).toEqual(expected)
  })

  it('a space without a price per night goes to a person', () => {
    expect(decide({ space: { ...SPACE_17, eurPerNight: null } })).toEqual({ do: 'hand_over', reason: 'no_price' })
  })

  it.each([['held'], ['booked']] as const)('a stay that already has the space %s is told so, whatever else is asked', (own) => {
    expect(decide({ own, accepted: { ...ALL_NIGHTS, priceEur: 60 } })).toEqual({ do: 'already', status: own })
  })
})

describe('the guest says yes', () => {
  it('a yes to exactly the offer holds the space, with the payment due before the first night starts', () => {
    expect(decide({ accepted: { ...ALL_NIGHTS, priceEur: 60 } })).toEqual({
      do: 'hold',
      space: 'Garage space no. 17',
      nights: ALL_NIGHTS,
      count: 4,
      priceEur: 60,
      remindAt: sat('12:40'),
      expiresAt: sat('15:00'),
    })
  })

  it.each([
    ['other nights', { from: '2026-11-29', to: '2026-12-02', priceEur: 60 }],
    ['another price', { ...ALL_NIGHTS, priceEur: 45 }],
  ])('a yes to an offer with %s is offered again, not held', (_, accepted) => {
    expect(decide({ accepted }).do).toEqual('offer')
  })

  it('a yes is never a hold of a space someone else took meanwhile', () => {
    expect(decide({ accepted: { ...ALL_NIGHTS, priceEur: 60 }, uses: [{ reservationId: 'rsv-other', ...ALL_NIGHTS }], alternative: STREET })).toEqual({
      do: 'no_space',
      reason: 'taken',
      alternative: STREET,
    })
  })
})

describe('how long a hold waits for the payment', () => {
  const H = 3_600_000
  it.each([
    ['a stay days ahead: the full time to pay', new Date('2026-11-28T10:00:00+01:00'), '2026-12-02', PAY_WITHIN_HOURS * H],
    ['the first night starts this afternoon: until it starts', sat('10:00'), '2026-11-28', 5 * H],
    ['the first night started already: the shortest hold', sat('16:00'), '2026-11-28', MIN_HOLD_HOURS * H],
    ['the first night starts within the shortest hold: the shortest hold', sat('14:00'), '2026-11-28', MIN_HOLD_HOURS * H],
  ])('%s', (_, now, firstNight, holdMs) => {
    expect(holdTimes(now, firstNight)).toEqual({ remindAt: new Date(now.getTime() + holdMs / 2), expiresAt: new Date(now.getTime() + holdMs) })
  })

  const hold = { remindAt: sat('12:00'), expiresAt: sat('14:00'), reminded: false }
  it.each([
    ['before the reminder: nothing', sat('11:59'), hold, null],
    ['at the reminder time: remind', sat('12:00'), hold, 'remind'],
    ['reminded already: nothing until it runs out', sat('13:00'), { ...hold, reminded: true }, null],
    ['run out: release', sat('14:00'), { ...hold, reminded: true }, 'release'],
    ['run out without a reminder sent: release, no late reminder', sat('15:00'), hold, 'release'],
  ])('%s', (_, now, h, expected) => {
    expect(holdTimer(h, now)).toEqual(expected)
  })
})

describe('the nights left and where else to park', () => {
  it('a stay that has not started yet keeps all its nights', () => {
    expect(nightsLeft(CARLOS, new Date('2026-11-20T10:00:00+01:00'))).toEqual(ALL_NIGHTS)
  })

  it.each([
    ['a note of a place without spaces of ours is the alternative', [{ instructions: STREET, numberOfSpaces: 0 }], STREET],
    ['a note about our own garage is no alternative', [{ instructions: 'Underground garage. Only for apartments with a booked space.', numberOfSpaces: 1 }], null],
    ['the nearest note that names one wins', [{ instructions: null, numberOfSpaces: null }, { instructions: STREET, numberOfSpaces: 0 }], STREET],
    ['no notes, no alternative', [], null],
  ])('%s', (_, notes, expected) => {
    expect(alternativeFrom(notes)).toEqual(expected)
  })
})
