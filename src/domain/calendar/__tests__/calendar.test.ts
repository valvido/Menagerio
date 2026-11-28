import { describe, expect, it } from 'vitest'
import {
  buildCalendar,
  calendarDays,
  doubleBookings,
  findClashes,
  needsYou,
  relocationDraft,
  relocationNights,
  replacementsFor,
  whoMoves,
  type CalendarBooking,
  type CalendarFlat,
  type CalendarHold,
  type CalendarMove,
} from '../index.ts'

const TODAY = '2026-11-28'

const flat = (unitId: string, name: string, extra: Partial<CalendarFlat> = {}): CalendarFlat => ({
  unitId,
  name,
  city: 'Berlin',
  buildingId: 'bld-kanal',
  propertyId: 'prp-kanal',
  bedrooms: 1,
  maxOccupancy: 2,
  ...extra,
})

const WORK = flat('unt-work', 'Kanalblick Work and Stay')
const LOFT = flat('unt-loft', 'Kanalblick Loft', { bedrooms: 2, maxOccupancy: 5 })
const STUDIO = flat('unt-studio', 'Lindenhof Studio 11', { buildingId: 'bld-linden', propertyId: 'prp-linden', bedrooms: 0, maxOccupancy: 2 })
const BALCONY = flat('unt-balcony', 'Lindenhof Balcony 21', { buildingId: 'bld-linden', propertyId: 'prp-linden', bedrooms: 1, maxOccupancy: 3 })
const VIENNA = flat('unt-top3', 'Hofgarten Classic 3', { city: 'Vienna', buildingId: 'bld-hof', propertyId: 'prp-hof' })
const FLATS = [WORK, LOFT, STUDIO, BALCONY, VIENNA]

const booking = (reservationId: string, unitId: string, arrival: string, departure: string, extra: Partial<CalendarBooking> = {}): CalendarBooking => ({
  reservationId,
  unitId,
  guestName: reservationId,
  channel: 'bookingcom',
  arrival,
  departure,
  lifecycleState: 'confirmed',
  paymentState: 'paid',
  createdAt: '2026-11-01T10:00:00+01:00',
  guests: 2,
  nightlyRate: 100,
  totalPaid: 300,
  ...extra,
})

// S08: Robert Kline (Expedia, 3 to 6 Dec, booked 26 Nov) and Mei Tanaka (Airbnb, 4 to 7 Dec, booked 12 Nov), both paid.
const ROBERT = booking('rsv-robert', 'unt-work', '2026-12-03', '2026-12-06', { guestName: 'Robert Kline', channel: 'expedia', createdAt: '2026-11-26T22:14:00+01:00', nightlyRate: 114, totalPaid: 442.65 })
const MEI = booking('rsv-mei', 'unt-work', '2026-12-04', '2026-12-07', { guestName: 'Mei Tanaka', channel: 'airbnbOfficial', createdAt: '2026-11-12T03:18:00+01:00' })
const HENRIK = booking('rsv-henrik', 'unt-work', '2026-11-21', '2026-12-03', { guestName: 'Henrik Lund', lifecycleState: 'during_stay', createdAt: '2026-11-05T11:02:00+01:00' })

describe('clashes and double bookings', () => {
  it('the Kanalblick double booking: Robert booked last, so Robert moves, for the nights both hold', () => {
    const [clash] = findClashes([HENRIK, ROBERT, MEI], TODAY)
    expect({ unit: clash.unitId, first: clash.bookings[0].reservationId, nights: clash.nights, bothPaid: clash.bothPaid, moves: clash.moves.reservationId, stays: clash.stays.reservationId }).toEqual({
      unit: 'unt-work',
      first: 'rsv-mei',
      nights: { from: '2026-12-04', to: '2026-12-06' },
      bothPaid: true,
      moves: 'rsv-robert',
      stays: 'rsv-mei',
    })
  })

  it.each([
    ['a departure on the arrival day is no clash', booking('a', 'u', '2026-12-01', '2026-12-03'), booking('b', 'u', '2026-12-03', '2026-12-05'), 0],
    ['bookings on different flats do not clash', booking('a', 'u', '2026-12-01', '2026-12-05'), booking('b', 'v', '2026-12-01', '2026-12-05'), 0],
    ['a cancelled booking does not clash', booking('a', 'u', '2026-12-01', '2026-12-05'), booking('b', 'u', '2026-12-02', '2026-12-04', { lifecycleState: 'cancelled' }), 0],
    ['a clash whose nights are over is gone', booking('a', 'u', '2026-11-20', '2026-11-27'), booking('b', 'u', '2026-11-25', '2026-11-28'), 0],
    ['one night shared is a clash', booking('a', 'u', '2026-12-01', '2026-12-04'), booking('b', 'u', '2026-12-03', '2026-12-06'), 1],
    ['one stay inside another is a clash', booking('a', 'u', '2026-12-01', '2026-12-10'), booking('b', 'u', '2026-12-03', '2026-12-04'), 1],
  ])('%s', (_, a, b, count) => {
    expect(findClashes([a, b], TODAY)).toHaveLength(count)
  })

  it.each([
    ['both paid', 'paid', 'paid', 1],
    ['paid and partly refunded since', 'paid', 'partially_refunded', 1],
    ['one guest has not paid', 'paid', 'awaiting_charge', 0],
    ['one guest paid only part', 'partially_paid', 'paid', 0],
  ])('a double booking counts only when both guests paid: %s', (_, p1, p2, count) => {
    const clashes = findClashes([booking('a', 'u', '2026-12-01', '2026-12-04', { paymentState: p1 }), booking('b', 'u', '2026-12-02', '2026-12-05', { paymentState: p2 })], TODAY)
    expect(doubleBookings(clashes, TODAY)).toHaveLength(count)
  })

  it('only the double bookings of this week need Central Ops today', () => {
    const thisWeek = [booking('a', 'u', '2026-12-03', '2026-12-06'), booking('b', 'u', '2026-12-04', '2026-12-07')]
    const nextWeek = [booking('c', 'v', '2026-12-08', '2026-12-10'), booking('d', 'v', '2026-12-09', '2026-12-11')]
    expect(doubleBookings(findClashes([...thisWeek, ...nextWeek], TODAY), TODAY).map((c) => c.unitId)).toEqual(['u'])
  })

  it.each([
    ['the booking that came in last moves', booking('a', 'u', '2026-12-05', '2026-12-08', { createdAt: '2026-11-01T10:00:00Z' }), booking('b', 'u', '2026-12-06', '2026-12-09', { createdAt: '2026-11-20T10:00:00Z' }), 'b'],
    ['also when it arrives first', booking('a', 'u', '2026-12-05', '2026-12-08', { createdAt: '2026-11-20T10:00:00Z' }), booking('b', 'u', '2026-12-04', '2026-12-09', { createdAt: '2026-11-01T10:00:00Z' }), 'a'],
    ['a guest already in the flat stays, however late they booked', booking('a', 'u', '2026-11-27', '2026-12-02', { createdAt: '2026-11-25T10:00:00Z' }), booking('b', 'u', '2026-11-30', '2026-12-03', { createdAt: '2026-11-01T10:00:00Z' }), 'b'],
  ])('who moves: %s', (_, a, b, moves) => {
    expect(whoMoves(a, b, TODAY).moves.reservationId).toBe(moves)
  })
})

describe('the calendar', () => {
  const window = { from: TODAY, days: 11 }
  const rowOf = (rows: ReturnType<typeof buildCalendar>, unitId: string) => rows.find((r) => r.flat.unitId === unitId)!

  it('the days start today and are labelled like the design', () => {
    expect(calendarDays(TODAY, 3, TODAY)).toEqual([
      { date: '2026-11-28', label: 'Sat 28', today: true },
      { date: '2026-11-29', label: 'Sun 29', today: false },
      { date: '2026-11-30', label: 'Mon 30', today: false },
    ])
  })

  it('a stay runs from midday on arrival to midday on departure; one that began before the window starts at its edge', () => {
    const rows = buildCalendar({ flats: FLATS, bookings: [HENRIK, ROBERT, MEI], moves: [], holds: [], asks: [], window, today: TODAY })
    expect(rowOf(rows, 'unt-work').bars.map(({ reservationId, start, end, lane, mark }) => ({ reservationId, start, end, lane, mark }))).toEqual([
      { reservationId: 'rsv-henrik', start: 0, end: 11, lane: 0, mark: 'booked' },
      { reservationId: 'rsv-robert', start: 11, end: 17, lane: 0, mark: 'clash' },
      { reservationId: 'rsv-mei', start: 13, end: 19, lane: 1, mark: 'clash' },
    ])
  })

  it('a stay past the window ends at its edge, and one outside it has no bar', () => {
    const rows = buildCalendar({
      flats: FLATS,
      bookings: [booking('long', 'unt-loft', '2026-12-06', '2026-12-20'), booking('later', 'unt-loft', '2027-01-02', '2027-01-05')],
      moves: [],
      holds: [],
      asks: [],
      window,
      today: TODAY,
    })
    expect(rowOf(rows, 'unt-loft').bars.map((b) => [b.reservationId, b.start, b.end])).toEqual([['long', 17, 22]])
  })

  it.each([
    ['a booking with an open move job is marked move requested', [{ jobId: 'J-1', reservationId: 'r', status: 'waiting', waitingFor: 'decision', title: 'Move', details: null, createdAt: TODAY }] as CalendarMove[], '2026-11-01T10:00:00Z', 'move'],
    ['a finished move job is no longer marked', [{ jobId: 'J-1', reservationId: 'r', status: 'done', waitingFor: null, title: 'Move', details: null, createdAt: TODAY }] as CalendarMove[], '2026-11-01T10:00:00Z', 'booked'],
    ['a booking that came in today, Berlin time, is new today', [], '2026-11-28T14:20:00+01:00', 'new'],
    ['one that came in just before midnight in Berlin is not', [], '2026-11-27T23:30:00+01:00', 'booked'],
  ])('%s', (_, moves, createdAt, mark) => {
    const rows = buildCalendar({ flats: FLATS, bookings: [booking('r', 'unt-loft', '2026-11-29', '2026-12-02', { createdAt })], moves, holds: [], asks: [], window, today: TODAY })
    expect(rowOf(rows, 'unt-loft').bars[0].mark).toBe(mark)
  })

  it('a flat held for a guest and an extension asked for show as asked, not booked', () => {
    const hold: CalendarHold = { offerId: 'o-1', unitId: 'unt-loft', reservationId: 'rsv-robert', from: '2026-12-03', to: '2026-12-06', status: 'open' }
    const arjun = booking('rsv-arjun', 'unt-top3', '2026-11-20', '2026-11-30', { guestName: 'Arjun Mehta' })
    const rows = buildCalendar({
      flats: FLATS,
      bookings: [ROBERT, arjun],
      moves: [],
      holds: [hold],
      asks: [{ caseId: 'C-7', reservationId: 'rsv-arjun', until: '2026-12-07', summary: 'Stay not extended', at: TODAY }],
      window,
      today: TODAY,
    })
    expect([rowOf(rows, 'unt-loft').bars[0], rowOf(rows, 'unt-top3').bars[1]].map((b) => [b.mark, b.start, b.end, b.label])).toEqual([
      ['asked', 11, 17, 'Robert · held'],
      ['asked', 5, 19, 'Arjun · extension?'],
    ])
  })

  it('once the guest said yes and the booking moved, the held flat shows the booking, not a hold', () => {
    const moved = { ...ROBERT, unitId: 'unt-loft' }
    const hold: CalendarHold = { offerId: 'o-1', unitId: 'unt-loft', reservationId: 'rsv-robert', from: '2026-12-03', to: '2026-12-06', status: 'accepted' }
    const rows = buildCalendar({ flats: FLATS, bookings: [moved, MEI], moves: [], holds: [hold], asks: [], window, today: TODAY })
    expect([rowOf(rows, 'unt-loft').bars.map((b) => b.mark), rowOf(rows, 'unt-work').bars.map((b) => b.mark)]).toEqual([['booked'], ['booked']])
  })

  it('the city filter keeps only that city’s flats', () => {
    const rows = buildCalendar({ flats: FLATS, bookings: [], moves: [], holds: [], asks: [], window, today: TODAY, city: 'Vienna' })
    expect(rows.map((r) => r.flat.unitId)).toEqual(['unt-top3'])
  })
})

describe('needs you', () => {
  const move = (jobId: string, reservationId: string, status: CalendarMove['status'], waitingFor: string | null, createdAt = '2026-11-28T13:30:00Z'): CalendarMove => ({ jobId, reservationId, status, waitingFor, title: 'Move', details: null, createdAt })
  const ANNA = booking('rsv-anna', 'unt-balcony', '2026-11-26', '2026-12-01', { guestName: 'Anna Zielińska' })

  it('double bookings first, then relocations waiting for Central Ops, then extensions the agent could not book', () => {
    const items = needsYou({
      flats: FLATS,
      bookings: [ROBERT, MEI, ANNA],
      moves: [move('J-2', 'rsv-anna', 'waiting', 'decision', '2026-11-28T17:10:00Z'), move('J-1', 'rsv-anna', 'done', null)],
      asks: [{ caseId: 'C-9', reservationId: 'rsv-anna', until: null, summary: 'Stay not extended', at: TODAY }],
      today: TODAY,
    })
    expect(items.map((i) => i.key)).toEqual(['double-rsv-mei-rsv-robert', 'move-J-2', 'ask-C-9'])
  })

  it('a relocation the guest is answering waits for the guest, not for Central Ops', () => {
    expect(needsYou({ flats: FLATS, bookings: [ANNA], moves: [move('J-2', 'rsv-anna', 'waiting', 'guest')], asks: [], today: TODAY })).toEqual([])
  })

  it('a double booking whose move is under way shows that move once, not twice', () => {
    const items = needsYou({ flats: FLATS, bookings: [ROBERT, MEI], moves: [move('J-5', 'rsv-robert', 'waiting', 'decision')], asks: [], today: TODAY })
    expect(items.map((i) => [i.key, i.kind === 'double_booking' ? i.move?.jobId : null])).toEqual([['double-rsv-mei-rsv-robert', 'J-5']])
  })

  it('an extension asked by a guest who has left is gone', () => {
    const gone = booking('rsv-gone', 'unt-loft', '2026-11-20', '2026-11-27')
    expect(needsYou({ flats: FLATS, bookings: [gone], moves: [], asks: [{ caseId: 'C-1', reservationId: 'rsv-gone', until: null, summary: '', at: TODAY }], today: TODAY })).toEqual([])
  })
})

describe('relocating a guest', () => {
  it('the nights to cover: from arrival for a guest still to come, from today for a guest in the flat, none once the stay is over', () => {
    expect([relocationNights(ROBERT, TODAY), relocationNights(HENRIK, TODAY), relocationNights(HENRIK, '2026-12-03')]).toEqual([
      { from: '2026-12-03', to: '2026-12-06' },
      { from: '2026-11-28', to: '2026-12-03' },
      null,
    ])
  })

  it('replacements for Robert: free flats in his city that fit everyone, same building first, never his own or one booked or held', () => {
    const carlos = booking('rsv-carlos', 'unt-loft', '2026-11-29', '2026-12-03') // leaves the morning Robert arrives
    const sarah = booking('rsv-sarah', 'unt-balcony', '2026-12-05', '2026-12-08') // shares the night of 5 Dec
    const replacements = replacementsFor({ booking: ROBERT, flats: FLATS, bookings: [ROBERT, MEI, carlos, sarah], holds: [], today: TODAY })
    expect(replacements.map((r) => [r.flat.unitId, r.where, r.downgrade !== null])).toEqual([
      ['unt-loft', 'same building', false],
      ['unt-studio', 'same city', true],
    ])
  })

  it('a flat held for another guest on one of the nights is not a replacement', () => {
    const held: CalendarHold = { offerId: 'o', unitId: 'unt-loft', reservationId: 'rsv-other', from: '2026-12-05', to: '2026-12-06', status: 'open' }
    const ids = replacementsFor({ booking: ROBERT, flats: FLATS, bookings: [ROBERT], holds: [held], today: TODAY }).map((r) => r.flat.unitId)
    expect(ids).not.toContain('unt-loft')
  })

  it('a flat too small for everyone is not a replacement', () => {
    const family = { ...ROBERT, guests: 3 }
    expect(replacementsFor({ booking: family, flats: FLATS, bookings: [family], holds: [], today: TODAY }).map((r) => r.flat.unitId)).toEqual(['unt-loft', 'unt-balcony'])
  })

  it('the draft to the guest names them, the flat and the dates, and asks before anything changes', () => {
    expect(relocationDraft({ guestName: 'Robert Kline', flatName: 'Kanalblick Work and Stay', nights: { from: '2026-12-03', to: '2026-12-06' }, reason: 'double_booking' })).toBe(
      'Hello Robert, this is Arbio. Kanalblick Work and Stay was booked twice for your dates (3 December to 6 December). That is our mistake, and we are very sorry. We have held another apartment for you at no extra cost. You can say yes or no to it on your request; nothing changes until you say yes.',
    )
  })
})
