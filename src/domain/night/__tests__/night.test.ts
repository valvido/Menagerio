import { describe, expect, it } from 'vitest'
import {
  afterSteps,
  batteryWarning,
  dayShiftOf,
  guestPhoneWarning,
  handoverDraft,
  handoverLine,
  isNight,
  markOf,
  nightLog,
  nightPhoneOf,
  nightShiftOf,
  onCallNote,
  stepsNow,
  tonightMark,
  type JobFacts,
  type NightCase,
  type StepFacts,
} from '../index.ts'

const at = (s: string) => new Date(s)
const SHIFT_END = at('2026-11-29T07:00:00+01:00')

describe('the night phone hours', () => {
  it.each([
    ['22:59 is still the day', '2026-11-28T22:59:00+01:00', false],
    ['23:00 starts the night', '2026-11-28T23:00:00+01:00', true],
    ['23:52 is night', '2026-11-28T23:52:00+01:00', true],
    ['06:59 is night', '2026-11-29T06:59:00+01:00', true],
    ['07:00 is the day again', '2026-11-29T07:00:00+01:00', false],
    ['noon is the day', '2026-11-28T12:00:00+01:00', false],
  ])('%s', (_, when, night) => {
    expect(isNight(at(when))).toBe(night)
  })

  it.each([
    ['before midnight, the shift that started at 23:00 today', '2026-11-28T23:52:00+01:00'],
    ['after midnight, the shift that started yesterday', '2026-11-29T06:50:00+01:00'],
  ])('%s', (_, when) => {
    expect(nightShiftOf(at(when))).toEqual({ start: at('2026-11-28T23:00:00+01:00'), end: SHIFT_END })
  })

  it('during the day, the shift is the night before', () => {
    expect(nightShiftOf(at('2026-11-29T10:00:00+01:00'))).toEqual({ start: at('2026-11-28T23:00:00+01:00'), end: SHIFT_END })
  })
})

describe('who has the night and who takes over', () => {
  const MAREK = { id: 'm', name: 'Marek Nowak', availability: 'Night phone 23:00 to 07:00, Fri to Sun' }
  const LENA = { id: 'l', name: 'Lena Hartmann', availability: 'Sat and Sun early shift 07:00 to 15:00 this week' }
  const AYLIN = { id: 'a', name: 'Aylin Demir', availability: 'Mon to Fri 09:00 to 17:00' }

  it('the night phone is the colleague whose availability says so', () => {
    expect(nightPhoneOf([AYLIN, LENA, MAREK])).toBe(MAREK)
  })

  it('the day shift is the colleague who starts at 07:00, never the night phone', () => {
    expect(dayShiftOf([MAREK, AYLIN, LENA])).toBe(LENA)
  })

  it('nobody starts at 07:00: no day shift', () => {
    expect(dayShiftOf([MAREK, AYLIN])).toBeNull()
  })
})

describe('warnings the agent works out', () => {
  it('a battery job still open: battery critical since it was opened, nobody changed it', () => {
    expect(batteryWarning({ battery: 5, since: at('2026-11-28T18:30:00+01:00'), closed: false })).toEqual({
      kind: 'battery_not_changed',
      text: 'Battery was critical (5%) since 18:30, nobody changed it.',
    })
  })

  it('the batteries were changed: no warning', () => {
    expect(batteryWarning({ battery: 5, since: at('2026-11-28T18:30:00+01:00'), closed: true })).toBeNull()
  })

  it.each([
    ['the phone at 8%', ['Hello?? My phone has 8% battery.'], 8],
    ['the latest level counts', ['Phone at 5%', 'Charged it, battery 60% now'], null],
    ['a percentage that is not about the phone', ['The heating is 20% warmer'], null],
    ['no level said', ['The door does not open.'], null],
  ])('%s', (_, lines, level) => {
    const warning = guestPhoneWarning(lines)
    expect(warning ? Number(warning.text.match(/(\d+)%/)![1]) : null).toBe(level)
  })
})

describe('Agent · do this now', () => {
  const facts = (over: Partial<StepFacts> = {}): StepFacts => ({
    guestFirstName: 'Daniel',
    doorDead: true,
    backup: { where: 'Bike room, rear courtyard' },
    keyGiven: false,
    onCall: { id: 's', name: 'Sophie Wendt', phone: '+49 171 39200 53', note: 'has a car and the spare keys box', called: false },
    buildingProblems: [],
    ...over,
  })

  it('a dead door with a backup key: the key box first, then the colleague on call', () => {
    expect(stepsNow(facts()).map((s) => s.kind)).toEqual(['send_key_box', 'call'])
  })

  it('the key was given: the key box step stays, marked done', () => {
    expect(stepsNow(facts({ keyGiven: true }))[0]).toMatchObject({ kind: 'send_key_box', done: true })
  })

  it('no backup key: straight to the colleague on call', () => {
    expect(stepsNow(facts({ backup: null })).map((s) => s.kind)).toEqual(['call'])
  })

  it('the door works: nothing about keys, only what the guest must know', () => {
    const steps = stepsNow(facts({ doorDead: false, buildingProblems: [{ caseId: 'C-2043', title: 'No heating or hot water in the front building', until: 'Monday' }] }))
    expect(steps.map((s) => s.kind)).toEqual(['tell_guest'])
  })

  it('a building problem is told with its case', () => {
    const [, , tell] = stepsNow(facts({ buildingProblems: [{ caseId: 'C-2043', title: 'No heating', until: null }] }))
    expect(tell).toMatchObject({ kind: 'tell_guest', text: 'Tell Daniel now: no heating (case C-2043).' })
  })

  it('after the key box, a job stays open until the key is back', () => {
    expect(afterSteps(stepsNow(facts()))).toMatch(/until the key is back/)
    expect(afterSteps(stepsNow(facts({ backup: null })))).toBeNull()
  })

  it('what the on-call availability says besides being on call', () => {
    expect(onCallNote('On call Sat 28.11. and Sun 29.11. Has a car and the spare keys box.')).toBe('has a car and the spare keys box')
    expect(onCallNote('On call Sat 28.11. and Sun 29.11.')).toBeNull()
  })
})

describe('marks: solved, contained, open', () => {
  const job = (over: Partial<JobFacts> = {}): JobFacts => ({
    title: 'Change lock batteries (5%) · Lindenhof Studio 11',
    status: 'to_do',
    urgency: 'low',
    dueAt: at('2026-11-30T10:00:00+01:00'),
    owner: 'Sophie Wendt',
    ...over,
  })
  const kase = (over: Partial<NightCase> = {}): NightCase => ({
    id: 'C-1',
    title: 'Cannot get in',
    place: 'Lindenhof Studio 11',
    status: 'in_progress',
    lastNote: null,
    jobs: [],
    ...over,
  })

  it.each([
    ['resolved is solved, even with a job left', kase({ status: 'resolved', jobs: [job({ urgency: 'urgent' })] }), 'solved'],
    ['waiting for a person is open', kase({ status: 'needs_you' }), 'open'],
    ['an urgent job still open is open', kase({ jobs: [job({ urgency: 'urgent' })] }), 'open'],
    ['a high job still open is open', kase({ jobs: [job({ urgency: 'high' })] }), 'open'],
    ['a job due by the end of the shift is open', kase({ jobs: [job({ dueAt: at('2026-11-29T06:00:00+01:00') })] }), 'open'],
    ['an urgent job done does not count', kase({ jobs: [job({ urgency: 'urgent', status: 'done' })] }), 'contained'],
    ['a low job due later is contained', kase({ jobs: [job()] }), 'contained'],
    ['nothing open, guest informed, is contained', kase({ status: 'waiting_on_guest' }), 'contained'],
  ])('%s', (_, c, mark) => {
    expect(markOf(c, SHIFT_END)).toBe(mark)
  })

  it('beside a call: contained while work is out, watch while nothing is', () => {
    expect([tonightMark(kase({ jobs: [job()] })), tonightMark(kase({ jobs: [job({ status: 'done' })] }))]).toEqual(['contained', 'watch'])
  })

  it('the line says what happened last and which jobs are open with whom', () => {
    expect(handoverLine(kase({ lastNote: 'Guest got in with the backup key at 00:19', jobs: [job({ urgency: 'urgent' }), job({ title: 'Backup key must go back', owner: 'Property Management Berlin' })] }))).toBe(
      'Guest got in with the backup key at 00:19. Still open: Change lock batteries (5%) · Lindenhof Studio 11 (Sophie Wendt); Backup key must go back (Property Management Berlin).',
    )
  })

  it('the draft lists open cases first, then contained, then solved', () => {
    const draft = handoverDraft(
      [kase({ id: 'C-3', status: 'resolved' }), kase({ id: 'C-2', jobs: [job()] }), kase({ id: 'C-10', status: 'needs_you' })],
      SHIFT_END,
    )
    expect(draft.map((l) => [l.caseId, l.mark])).toEqual([
      ['C-10', 'open'],
      ['C-2', 'contained'],
      ['C-3', 'solved'],
    ])
  })

  it('the night log counts calls taken, calls to building management and updates to guests', () => {
    expect(nightLog({ callsAnswered: 2, colleagueCalls: [{ buildingManagement: true }, { buildingManagement: false }], messagesToGuests: 9 })).toEqual({
      callsTaken: 2,
      callsToBuildingManagement: 1,
      updatesToGuests: 9,
    })
  })
})
