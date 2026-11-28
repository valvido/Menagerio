import { describe, expect, it } from 'vitest'
import { buildBrain, type BrainSources, type FindingKind } from '../index.ts'
import { IDS, cleaning, email, note, repair, unitWith, world } from './world.ts'

/** The findings of one kind, as [place, the entries to check, first one first]. */
const found = (sources: BrainSources, kind: FindingKind) =>
  buildBrain(sources)
    .findings.filter((f) => f.kind === kind)
    .map((f) => [f.placeId, f.nodeIds])

const SOMMER = { name: 'Kanalbogen Hausverwaltung', email: 'service@kanalbogen-hv.example' }
const ROUTER_NOTE = note('kne-wifi', 'Kanalblick 1.2 internet', 'WLAN: **Kanalblick-12**\nRouter: Vodafone Station.', '2025-06-12T12:30:00+02:00', [IDS.workAndStay])
const ROUTER_JOB = repair(7, IDS.workAndStay, 'Replace the router (wifi very slow)', '2026-11-15', 'Old Vodafone Station replaced by a FRITZ!Box. New network KB12-5G.')

describe('sources that disagree', () => {
  const studioNotes = (code: string) => unitWith(IDS.studio11, { operationalInfo: { notes: `Backup keybox in the bike room, code ${code}.` } })
  const keypadNote = note('kne-door', 'Studio 11: door and keypad', 'Backup key: keybox in the bike room, code 1937.', '2026-10-02T14:10:00+02:00', [IDS.studio11])

  it('two different key box codes for one unit need checking, and neither code is shown', () => {
    const brain = buildBrain(world({ units: [studioNotes('2580')], knowledge: [keypadNote] }))
    const [finding] = brain.findings.filter((f) => f.kind === 'disagrees')
    expect({
      place: finding?.placeId,
      topic: finding?.topic,
      entries: [...(finding?.nodeIds ?? [])].sort(),
      showsACode: /\d{4}/.test(`${finding?.title} ${finding?.why}`.replace(/\b20\d\d\b/g, '')),
      linked: brain.edges.some((e) => e.rel === 'disagrees_with'),
    }).toEqual({ place: IDS.studio11, topic: 'access', entries: ['kne-door', `${IDS.studio11}#notes`], showsACode: false, linked: true })
  })

  it('the same key box code in both places is fine', () => {
    expect(found(world({ units: [studioNotes('1937')], knowledge: [keypadNote] }), 'disagrees')).toEqual([])
  })

  it('names the wifi network fewer sources state first: the one to check', () => {
    const sources = world({
      units: [unitWith(IDS.workAndStay, { profile: { wifiDetails: { ssid: 'KB12-5G' } } })],
      knowledge: [ROUTER_NOTE],
      cleaningAndRepairs: [ROUTER_JOB],
    })
    expect(found(sources, 'disagrees')).toEqual([[IDS.workAndStay, ['kne-wifi', `${IDS.workAndStay}#wifi`, 'job:7']]])
  })
})

describe('knowledge entries that may be out of date', () => {
  it.each([
    ['a repair after the entry, same unit, same topic', [ROUTER_JOB], [], [[IDS.workAndStay, ['kne-wifi', 'job:7']]]],
    ['a repair before the entry was written', [repair(7, IDS.workAndStay, 'Replace the router', '2025-03-01')], [], []],
    ['a newer repair on the same topic in another unit', [repair(7, IDS.kanalLoft, 'Replace the router', '2026-11-15')], [], []],
    ['a newer repair in the unit on another topic', [repair(7, IDS.workAndStay, 'Washing machine does not spin', '2026-11-20')], [], []],
  ])('%s', (_, jobs, emails, expected) => {
    expect(found(world({ knowledge: [ROUTER_NOTE], cleaningAndRepairs: jobs, emails }), 'out_of_date')).toEqual(expected)
  })

  const doorCode = note('kne-code', 'Kanalblick: building door code', 'Code November 2026: 4471#', '2026-10-29T10:00:00+01:00', [IDS.kanalblick])

  it('an email that announces a change from a day on makes the older entry need checking', () => {
    const announces = email('e1', 'Neuer Türcode Am Kanalbogen 7 ab 01.12.2026', 'Ab dem 01.12.2026 gilt für die Haustür der neue Code: 8124#', '2026-11-27T11:02:00+01:00', SOMMER)
    expect(found(world({ knowledge: [doorCode], emails: [announces] }), 'out_of_date')).toEqual([[IDS.kanalblick, ['kne-code', 'email:e1']]])
  })

  it('an email the database hands over in UTC is still newer than a note written minutes before it', () => {
    const note1130 = note('kne-code', 'Kanalblick: building door code', 'The code changes monthly.', '2026-11-27T11:30:00+01:00', [IDS.kanalblick])
    const at1145 = email('e1', 'Neuer Türcode Am Kanalbogen 7 ab 01.12.2026', 'Ab dem 01.12.2026 gilt ein neuer Code.', '2026-11-27T10:45:00+00:00', SOMMER)
    expect(found(world({ knowledge: [note1130], emails: [at1145] }), 'out_of_date')).toEqual([[IDS.kanalblick, ['kne-code', 'email:e1']]])
  })

  it('an email that names no day changes no fact', () => {
    const asks = email('e1', 'Haustür Am Kanalbogen 7', 'Die Haustür klemmt, bitte fest zuziehen.', '2026-11-27T11:02:00+01:00', SOMMER)
    expect(found(world({ knowledge: [doorCode], emails: [asks] }), 'out_of_date')).toEqual([])
  })

  it('equipment replaced after the entry was written makes it need checking', () => {
    const router = { resourceId: 'ame-router', name: 'Router', status: 'operational', notes: 'Replaced 15.11.2026, old one was a Vodafone Station' }
    const sources = world({ units: [unitWith(IDS.workAndStay, { equipmentAndAmenities: [router] })], knowledge: [ROUTER_NOTE] })
    expect(found(sources, 'out_of_date')).toEqual([[IDS.workAndStay, ['kne-wifi', 'ame-router']]])
  })
})

describe('equipment that does not work', () => {
  const washer = (status: string) => ({ resourceId: 'ame-washer', name: 'Washing machine', status, statusNote: 'Drum does not spin.' })
  const loft = (status: string, laundry: string) => unitWith(IDS.kanalLoft, { equipmentAndAmenities: [washer(status)], profile: { facilities: { laundry } } })

  it.each([
    ['out of order, and the unit data still promises it', 'out_of_order', 'Washing machine and dryer in the bathroom', [[IDS.kanalLoft, ['ame-washer', `${IDS.kanalLoft}#laundry`]]]],
    ['out of order, and the unit data says there is none', 'out_of_order', 'No washing machine. Laundromat 400 m.', [[IDS.kanalLoft, ['ame-washer']]]],
    ['working', 'operational', 'Washing machine and dryer in the bathroom', []],
  ])('%s', (_, status, laundry, expected) => {
    expect(found(world({ units: [loft(status, laundry)] }), 'not_working')).toEqual(expected)
  })
})

describe('problems that keep coming back', () => {
  const mould = (id: number, day: string) => repair(id, IDS.loft31, 'Anti mould treatment, bathroom', day)

  it.each([
    ['the team notes say it came back', { units: [unitWith(IDS.loft31, { operationalInfo: { notes: 'Mould on the bathroom ceiling. Came back several times.' } })] }, [[IDS.loft31, [`${IDS.loft31}#notes`]]]],
    ['two jobs months apart are two episodes', { cleaningAndRepairs: [mould(1, '2026-01-20'), mould(2, '2026-10-16')] }, [[IDS.loft31, ['job:1', 'job:2']]]],
    ['three jobs in one week are one episode', { cleaningAndRepairs: [cleaning(1, IDS.loft31, 'Extra cleaning: mould', '2026-10-15', 'Cleaned.'), mould(2, '2026-10-16'), mould(3, '2026-10-21')] }, []],
    ['one repair', { cleaningAndRepairs: [mould(1, '2026-10-16')] }, []],
    ['a repair and a job that is only planned', { cleaningAndRepairs: [mould(1, '2026-10-16'), { ...mould(2, '2026-12-10'), status: 'not_started' }] }, []],
  ])('%s', (_, extra, expected) => {
    expect(found(world(extra), 'keeps_coming_back')).toEqual(expected)
  })
})

describe('paid double bookings (S08)', () => {
  const stay = (
    id: string,
    unit: string,
    guest: string,
    arrival: string,
    departure: string,
    extra: Partial<NonNullable<BrainSources['reservations']>[number]> = {},
  ) => ({
    resource_id: id,
    unit_resource_id: unit,
    guest_full_name: guest,
    channel_name: 'bookingcom',
    arrival_date: arrival,
    departure_date: departure,
    lifecycle_state: 'confirmed',
    payment_state: 'paid',
    doc: { reservationCreatedAt: '2026-11-12T03:18:00+01:00' },
    ...extra,
  })

  const HENRIK = stay('rsv-henrik', IDS.workAndStay, 'Henrik Lund', '2026-11-21', '2026-12-03', { lifecycle_state: 'during_stay' })
  const MEI = stay('rsv-mei', IDS.workAndStay, 'Mei Tanaka', '2026-12-04', '2026-12-07', { channel_name: 'airbnbOfficial' })
  const ROBERT = stay('rsv-robert', IDS.workAndStay, 'Robert Kline', '2026-12-03', '2026-12-06', {
    channel_name: 'expedia',
    doc: { reservationCreatedAt: '2026-11-26T22:14:00+01:00' },
  })

  it('catches Kanalblick 1.2 (Kline vs. Tanaka) at snapshot time, sorted first and marked staff-only', () => {
    const brain = buildBrain(world({ reservations: [HENRIK, ROBERT, MEI], today: '2026-11-28' }))
    const [first] = brain.findings
    expect(first).toMatchObject({
      kind: 'double_booking',
      placeId: IDS.workAndStay,
      topic: 'stay',
      nodeIds: [IDS.workAndStay],
      staffOnly: true,
    })
    expect(first.title).toContain('Kanalblick Work and Stay')
    expect(first.why).toContain('Mei Tanaka')
    expect(first.why).toContain('Robert Kline')
    expect(first.why).toContain('Robert Kline moves')
    expect(first.why).toContain('1 Dec')
  })

  it.each([
    ['same-day turnover is fine', [HENRIK, ROBERT], 0],
    ['unpaid overlap does not count', [MEI, { ...ROBERT, payment_state: 'awaiting_charge' }], 0],
    ['cancelled overlap does not count', [MEI, { ...ROBERT, lifecycle_state: 'cancelled' }], 0],
    ['overlap more than 7 days away waits', [stay('a', IDS.workAndStay, 'A', '2026-12-10', '2026-12-13'), stay('b', IDS.workAndStay, 'B', '2026-12-11', '2026-12-14')], 0],
  ])('%s', (_, reservations, count) => {
    expect(found(world({ reservations, today: '2026-11-28' }), 'double_booking')).toHaveLength(count)
  })
})
