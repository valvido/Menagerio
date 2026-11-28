import { describe, expect, it } from 'vitest'
import {
  afterAnswer,
  ANSWER_WITHIN_MS,
  answerBy,
  doneLine,
  downgradeOf,
  hasFreeFlat,
  HOTEL_CAP_EUR_PER_NIGHT,
  mayAnswer,
  mayOffer,
  moveRequestReply,
  nightsToCover,
  prepareMoveOptions,
  rankFlats,
  refundFor,
  type FreeFlat,
  type MoveStay,
} from '../index.ts'

// Anna in Lindenhof Loft 31 (back building): 3 guests, 1 bedroom, 118 € a night, leaves Tue 1 Dec.
const ANNA: MoveStay = {
  unitId: 'unt-loft31',
  unitName: 'Lindenhof Loft 31',
  buildingId: 'bld-back',
  propertyId: 'prp-lindenhof',
  guests: 3,
  bedrooms: 1,
  nightlyRate: 118,
  totalPaid: 699.25,
  departureDate: '2026-12-01',
}

const flat = (unitName: string, over: Partial<FreeFlat> = {}): FreeFlat => ({
  unitId: `unt-${unitName.toLowerCase().replace(/\W+/g, '')}`,
  unitName,
  buildingId: 'bld-front',
  propertyId: 'prp-lindenhof',
  maxOccupancy: 4,
  bedrooms: 1,
  buildingProblem: false,
  ...over,
})

describe('the nights to cover', () => {
  it.each([
    ['tonight only, asked on Saturday', { coveredUntil: null, tonightOnly: true }, { from: '2026-11-28', to: '2026-11-29' }],
    ['the rest of the stay', { coveredUntil: null, tonightOnly: false }, { from: '2026-11-28', to: '2026-12-01' }],
    ['after a hotel for tonight was accepted, the rest starts on Sunday', { coveredUntil: '2026-11-29', tonightOnly: false }, { from: '2026-11-29', to: '2026-12-01' }],
    ['an offer that covered an earlier night does not move today back', { coveredUntil: '2026-11-27', tonightOnly: false }, { from: '2026-11-28', to: '2026-12-01' }],
    ['nothing left when every night is covered', { coveredUntil: '2026-12-01', tonightOnly: false }, null],
  ])('%s', (_, input, expected) => {
    expect(nightsToCover({ today: '2026-11-28', departureDate: '2026-12-01', ...input })).toEqual(expected)
  })

  it('tonight only on the departure day leaves nothing to cover', () => {
    expect(nightsToCover({ today: '2026-12-01', departureDate: '2026-12-01', coveredUntil: null, tonightOnly: true })).toBeNull()
  })
})

describe('which flat first, in Arbio’s order', () => {
  it('same building, then the same property, then the city; a downgrade comes after', () => {
    const city = flat('Kanalblick Loft', { buildingId: 'bld-kanal', propertyId: 'prp-kanal', bedrooms: 2 })
    const property = flat('Lindenhof Balcony 21')
    const sameBuildingStudio = flat('Back Studio', { buildingId: 'bld-back', bedrooms: 0 })
    const sameBuilding = flat('Back Flat', { buildingId: 'bld-back', bedrooms: 2 })
    expect(rankFlats(ANNA, [city, property, sameBuildingStudio, sameBuilding]).map((f) => f.unitName)).toEqual([
      'Back Flat',
      'Back Studio',
      'Lindenhof Balcony 21',
      'Kanalblick Loft',
    ])
  })

  it('never a flat too small for everyone, the guest’s own flat, or one in a building with an open problem', () => {
    const tooSmall = flat('Studio 11', { maxOccupancy: 2, bedrooms: 0 })
    const own = flat('Lindenhof Loft 31', { unitId: ANNA.unitId })
    const brokenBuilding = flat('Balcony 21', { buildingProblem: true })
    expect(rankFlats(ANNA, [tooSmall, own, brokenBuilding])).toEqual([])
  })
})

describe('a downgrade is said plainly', () => {
  it.each([
    [0, 'studio'],
    [1, null],
    [2, null],
  ])('%i bedrooms for a one-bedroom stay', (bedrooms, word) => {
    const said = downgradeOf(ANNA, { bedrooms })
    expect(word === null ? said : said?.includes(word)).toBe(word === null ? null : true)
  })

  it('names how many bedrooms fewer', () => {
    expect(downgradeOf({ ...ANNA, bedrooms: 2 }, { bedrooms: 1 })).toMatch(/1 bedroom, one fewer/)
  })
})

describe('refund limits', () => {
  it('refunds the nightly rate for each unused night', () => {
    expect(refundFor(ANNA, { from: '2026-11-29', to: '2026-12-01' })).toBe(236)
  })

  it('never more than the guest paid', () => {
    expect(refundFor({ nightlyRate: 118, totalPaid: 150 }, { from: '2026-11-28', to: '2026-12-01' })).toBe(150)
  })

  it('never more than the guest paid, less what was refunded already', () => {
    expect(refundFor({ nightlyRate: 118, totalPaid: 300 }, { from: '2026-11-29', to: '2026-12-01' }, 100)).toBe(200)
    expect(refundFor({ nightlyRate: 118, totalPaid: 300 }, { from: '2026-11-29', to: '2026-12-01' }, 300)).toBe(0)
  })
})

describe('the options Central Ops gets', () => {
  const today = '2026-11-28'

  it('a hotel for tonight only: no refund, since cancelling one night in the middle of a stay is not a checkout', () => {
    const options = prepareMoveOptions({ stay: ANNA, flats: [], nights: { from: today, to: '2026-11-29' }, today })
    expect(options.map((o) => [o.id, o.costEur, o.offer?.kind])).toEqual([['hotel', HOTEL_CAP_EUR_PER_NIGHT, 'hotel']])
    expect(options[0].offer?.title).toBe('A hotel nearby for tonight')
  })

  it('with no flat free until departure: a hotel up to the cap, then cancelling the nights with a refund', () => {
    const options = prepareMoveOptions({ stay: ANNA, flats: [], nights: { from: today, to: ANNA.departureDate }, today })
    expect(options.map((o) => [o.id, o.costEur])).toEqual([
      ['hotel', 3 * HOTEL_CAP_EUR_PER_NIGHT],
      ['refund', 354],
    ])
  })

  it('no refund option when the nights are refunded already', () => {
    const options = prepareMoveOptions({ stay: { ...ANNA, totalPaid: 354 }, flats: [], nights: { from: today, to: ANNA.departureDate }, today, alreadyRefunded: 354 })
    expect(options.map((o) => o.id)).toEqual(['hotel'])
  })

  it('the two best flats, each its own option keyed on the flat, so another can be offered after the guest declines one', () => {
    const balcony = flat('Lindenhof Balcony 21')
    const kanal = flat('Kanalblick Loft', { buildingId: 'bld-kanal', propertyId: 'prp-kanal', bedrooms: 2 })
    const third = flat('Hofgarten', { buildingId: 'bld-hof', propertyId: 'prp-hof', bedrooms: 3 })
    const options = prepareMoveOptions({ stay: ANNA, flats: [kanal, third, balcony], nights: { from: '2026-11-29', to: ANNA.departureDate }, today })
    expect(options.map((o) => o.id)).toEqual([`move-${balcony.unitId}`, `move-${kanal.unitId}`, 'hotel', 'refund'])
    const result = afterAnswer({ options, declined: [], offer: { optionId: `move-${balcony.unitId}`, kind: 'move' }, answer: 'no' })
    expect(result.next === 'decide_again' && result.remaining[0].id).toBe(`move-${kanal.unitId}`)
  })

  it.each([
    ['a third flat Central Ops picked itself is offered too, in its place', 'third', true],
    ['a flat that does not fit everyone is not, even when picked', 'small', false],
  ])('%s', (_, pick, offered) => {
    const balcony = flat('Lindenhof Balcony 21')
    const kanal = flat('Kanalblick Loft', { buildingId: 'bld-kanal', propertyId: 'prp-kanal', bedrooms: 2 })
    const third = flat('Hofgarten', { buildingId: 'bld-hof', propertyId: 'prp-hof', bedrooms: 3 })
    const small = flat('Tiny', { maxOccupancy: 2 })
    const include = pick === 'third' ? third.unitId : small.unitId
    const options = prepareMoveOptions({ stay: ANNA, flats: [kanal, third, balcony, small], nights: { from: '2026-11-29', to: ANNA.departureDate }, today, include })
    expect(options.map((o) => o.id)).toEqual([`move-${balcony.unitId}`, `move-${kanal.unitId}`, ...(offered ? [`move-${third.unitId}`] : []), 'hotel', 'refund'])
  })

  it('with a flat free: the move first, at no cost, with the flat and the nights in the offer', () => {
    const balcony = flat('Lindenhof Balcony 21')
    const nights = { from: '2026-11-29', to: '2026-12-01' }
    const [move, hotel, refund] = prepareMoveOptions({ stay: ANNA, flats: [balcony], nights, today })
    expect(move).toMatchObject({ id: `move-${balcony.unitId}`, costEur: 0, offer: { kind: 'move', unitId: balcony.unitId, from: nights.from, to: nights.to } })
    expect(move.offer?.downgrade).toBeUndefined()
    expect([hotel.costEur, refund.offer?.amountEur]).toEqual([2 * HOTEL_CAP_EUR_PER_NIGHT, 236])
  })

  it('a flat that is a downgrade carries the downgrade into the guest’s offer', () => {
    const [move] = prepareMoveOptions({ stay: { ...ANNA, guests: 2 }, flats: [flat('Studio 11', { maxOccupancy: 2, bedrooms: 0 })], nights: { from: today, to: '2026-12-01' }, today })
    expect(move.offer?.downgrade).toMatch(/studio/)
  })
})

describe('one option at a time', () => {
  it.each([
    ['the case has no open offer and the option was not declined', { openOfferOnCase: false, declined: [] }, null],
    ['the guest has an offer to answer first', { openOfferOnCase: true, declined: [] }, 'conflict'],
    ['the guest already said no to it', { openOfferOnCase: false, declined: ['hotel'] }, 'conflict'],
  ])('%s', (_, input, code) => {
    expect(mayOffer({ optionId: 'hotel', ...input })?.code ?? null).toBe(code)
  })
})

describe('answering an offer', () => {
  const madeAt = new Date('2026-11-28T14:00:00+01:00')
  const by = answerBy(madeAt)

  it('the guest has an hour to answer', () => {
    expect(by.getTime() - madeAt.getTime()).toBe(ANSWER_WITHIN_MS)
  })

  it.each([
    ['open and in time', 'open', new Date('2026-11-28T14:59:00+01:00'), null],
    ['after the time ran out: no answer is not a yes', 'open', new Date('2026-11-28T15:01:00+01:00'), 'conflict'],
    ['already answered', 'accepted', new Date('2026-11-28T14:10:00+01:00'), 'conflict'],
    ['already ran out', 'expired', new Date('2026-11-28T14:10:00+01:00'), 'conflict'],
  ] as const)('%s', (_, status, at, code) => {
    expect(mayAnswer({ status, answerBy: by }, at)?.code ?? null).toBe(code)
  })
})

describe('after the answer', () => {
  const options = prepareMoveOptions({ stay: ANNA, flats: [flat('Lindenhof Balcony 21')], nights: { from: '2026-11-29', to: '2026-12-01' }, today: '2026-11-28' })

  it('yes to a move or a hotel: Central Ops carries it out', () => {
    expect(afterAnswer({ options, declined: [], offer: { optionId: 'hotel', kind: 'hotel' }, answer: 'yes' })).toMatchObject({ next: 'carry_out', toGuestExperience: false })
  })

  it('yes to a refund: Guest Experience sends it', () => {
    expect(afterAnswer({ options, declined: [], offer: { optionId: 'refund', kind: 'refund' }, answer: 'yes' })).toMatchObject({ next: 'carry_out', toGuestExperience: true })
  })

  it('no: Central Ops chooses again among the options the guest has not declined', () => {
    const result = afterAnswer({ options, declined: [options[0].id], offer: { optionId: 'hotel', kind: 'hotel' }, answer: 'no' })
    expect(result.next === 'decide_again' && result.remaining.map((o) => o.id)).toEqual(['refund'])
  })

  it('no to the last option: nothing is left, a person takes over', () => {
    expect(afterAnswer({ options, declined: [options[0].id, 'hotel'], offer: { optionId: 'refund', kind: 'refund' }, answer: 'no' }).next).toBe('nothing_left')
  })
})

it('the guest is told what was done, by the option chosen', () => {
  expect([doneLine('hotel'), doneLine('move'), doneLine('refund')]).toEqual(['Your hotel is booked.', 'Your move is arranged.', 'Your refund is on its way.'])
})

describe('the first reply after asking Central Ops for another place', () => {
  const today = '2026-11-28'

  it('recognises free Arbio apartments keyed as move-<unitId> and tells the guest one may be free', () => {
    const balcony = flat('Lindenhof Balcony 21')
    const nights = { from: '2026-11-29', to: '2026-12-01' }
    const options = prepareMoveOptions({ stay: ANNA, flats: [balcony], nights, today })
    expect(hasFreeFlat(options)).toBe(true)
    const reply = moveRequestReply({ guestName: 'Anna Weber', nights, today, options })
    expect(reply).toContain('I am sorry, Anna.')
    expect(reply).toContain('from the next night until you leave')
    expect(reply).toContain('There may be a free Arbio apartment for you.')
    expect(reply).not.toContain('No other Arbio apartment is free')
  })

  it('says no Arbio apartment is free when only hotel/refund options were prepared', () => {
    const nights = { from: today, to: '2026-11-29' }
    const options = prepareMoveOptions({ stay: ANNA, flats: [], nights, today })
    expect(hasFreeFlat(options)).toBe(false)
    const reply = moveRequestReply({ guestName: 'Anna Weber', nights, today, options })
    expect(reply).toContain('for tonight')
    expect(reply).toContain('No other Arbio apartment is free, so we are looking at a hotel nearby.')
  })
})
