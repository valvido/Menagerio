import { describe, expect, it } from 'vitest'
import { addressOf, alertText, officeClosed, onCallOf, retryDelayMs, toE164, type Member } from '../index.ts'

const member = (name: string, availability: string, contacts: Member['contacts'] = [], description = ''): Member => ({
  id: name.toLowerCase().replace(/\s+/g, '-'),
  name,
  description,
  availability,
  contacts,
})

// As in Arbio's people directory.
const jonas = member('Jonas Albrecht', 'Mon to Fri. On call this weekend: Sophie', [{ type: 'phone', value: '+49 171 39200 55' }])
const sophie = member('Sophie Wendt', 'On call Sat 28.11. and Sun 29.11. Has a car and the spare keys box.', [{ type: 'phone', value: '+49 172 555 0101' }])
const katharina = member('Katharina Gruber', 'Mon to Fri, on call this weekend', [{ type: 'phone', value: '+43 000 678 5589' }])
const stefan = member('Stefan Huber', 'Mon to Fri, not reachable on weekends', [{ type: 'phone', value: '+43 000 698 1733' }])
const marek = member('Marek Nowak', 'Night phone 23:00 to 07:00, Fri to Sun', [], 'Guest Communication, night on call')
const aylin = member('Aylin Demir', 'Weekdays', [{ type: 'email', value: 'aylin.demir@arbio.example' }])

describe('who is on call', () => {
  it.each([
    ['a colleague named by another ("On call this weekend: Sophie")', [jonas, sophie], sophie],
    ['the named colleague even when listed first', [sophie, jonas], sophie],
    ['the named colleague over another who says they are on call', [jonas, member('Lea Vogel', 'On call nights'), sophie], sophie],
    ['someone who says they are on call', [stefan, katharina], katharina],
    ['the night phone', [aylin, marek], marek],
    ['nobody when the directory names no one', [aylin, stefan], null],
    ['nobody when the named colleague is not in the team', [jonas], null],
  ])('%s', (_, members, expected) => {
    expect(onCallOf(members)).toEqual(expected)
  })
})

describe('how to reach a colleague', () => {
  it.each([
    ['+49 171 39200 55', '+491713920055'],
    ['0049 30 1234567', '+49301234567'],
    ['+43 (0) 000-678/5589', '+4300006785589'],
    ['030 1234567', null],
    ['+0 123 4567', null],
    ['+49 1', null],
  ])('%s is %s in E.164', (phone, expected) => {
    expect(toE164(phone)).toBe(expected)
  })

  it('texts a colleague with a phone, emails one without, and cannot reach one with neither', () => {
    expect([addressOf(sophie), addressOf(aylin), addressOf(marek)]).toEqual([
      { channel: 'sms', to: '+491725550101' },
      { channel: 'email', to: 'aylin.demir@arbio.example' },
      null,
    ])
  })
})

describe('when the office is closed', () => {
  it.each([
    ['Saturday morning', '2026-11-28T10:00:00+01:00', true],
    ['Sunday afternoon', '2026-11-29T15:00:00+01:00', true],
    ['Monday 07:59', '2026-11-30T07:59:00+01:00', true],
    ['Monday 08:00', '2026-11-30T08:00:00+01:00', false],
    ['Friday 17:59', '2026-12-04T17:59:00+01:00', false],
    ['Friday 18:00', '2026-12-04T18:00:00+01:00', true],
    ['a summer Tuesday 08:30 (UTC+2)', '2026-07-07T08:30:00+02:00', false],
  ])('%s: %s', (_, at, closed) => {
    expect(officeClosed(new Date(at))).toBe(closed)
  })
})

describe('the alert text', () => {
  it('names the job, the place and the due time in Berlin', () => {
    expect(alertText({ id: 'J-5120', title: 'Heating technician for Lindenhof Loft 31', place: 'Lindenhof Loft 31', dueAt: new Date('2026-11-28T09:00:00Z') })).toBe(
      'Menagerio: URGENT J-5120 Heating technician for Lindenhof Loft 31 · Lindenhof Loft 31 · due 10:00. Open the management app.',
    )
  })
})

describe('retries', () => {
  it('wait twice as long after each failed attempt', () => {
    expect([0, 1, 2, 3, 4].map(retryDelayMs)).toEqual([0, 30_000, 60_000, 120_000, 240_000])
  })
})
