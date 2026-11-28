import { describe, expect, it } from 'vitest'
import { overviewOf, startOfBerlinDay, type LogRow } from '../index.ts'

const NOW = new Date('2026-11-28T18:00:00+01:00')
let seq = 0
const ev = (caseId: string, kind: string, at: string, actorKind = 'agent'): LogRow => ({
  db: 'test', source: 'event', id: String(++seq), caseId, jobId: null, kind, actorKind, visibility: 'internal', at: new Date(at).toISOString(),
})
const msg = (caseId: string, actorKind: string, at: string, visibility: 'guest' | 'internal' = 'guest'): LogRow => ({
  db: 'test', source: 'message', id: `m${++seq}`, caseId, jobId: null, kind: 'message', actorKind, visibility, at: new Date(at).toISOString(),
})
const t = (hhmm: string, day = '2026-11-28') => `${day}T${hhmm}:00+01:00`

describe('the Overview numbers', () => {
  it('counts cases opened today and those no person had to step in on', () => {
    const rows = [
      // C-1: the agent alone, resolved today after 2 hours
      ev('C-1', 'case_opened', t('09:00')), msg('C-1', 'guest', t('09:00')), msg('C-1', 'agent', t('09:01')),
      ev('C-1', 'case_resolved', t('11:00')),
      // C-2: handed to a person, taken over, still open
      ev('C-2', 'case_opened', t('10:00')), ev('C-2', 'needs_you', t('10:05')), ev('C-2', 'taken_over', t('10:10'), 'colleague'),
      // C-3: needs you right now
      ev('C-3', 'case_opened', t('17:00')), ev('C-3', 'needs_you', t('17:01')),
      // C-4: yesterday, resolved today by a colleague
      ev('C-4', 'case_opened', t('20:00', '2026-11-27')), ev('C-4', 'case_resolved', t('08:00'), 'colleague'),
      // C-5: opened after now: not yet
      ev('C-5', 'case_opened', t('19:00')),
    ]
    const o = overviewOf(rows, NOW)
    expect({ today: o.today, needsYouNow: o.needsYouNow }).toEqual({
      today: { opened: 3, withoutPerson: 1, resolved: 2, resolvedWithoutPerson: 1 },
      needsYouNow: 1,
    })
  })

  it('a case handed back to the agent after a takeover still counts as one a person stepped in on, and is not waiting', () => {
    const rows = [ev('C-1', 'case_opened', t('09:00')), ev('C-1', 'needs_you', t('09:01')), ev('C-1', 'taken_over', t('09:02'), 'colleague'), ev('C-1', 'handed_back', t('09:03'), 'colleague')]
    const o = overviewOf(rows, NOW)
    expect({ today: o.today, needsYouNow: o.needsYouNow }).toEqual({ today: { opened: 1, withoutPerson: 0, resolved: 0, resolvedWithoutPerson: 0 }, needsYouNow: 0 })
  })

  it('first reply is the first guest-visible answer after the guest first wrote, over the last 24 hours', () => {
    const s = (iso: string, sec: number) => new Date(new Date(iso).getTime() + sec * 1000).toISOString()
    const rows = [
      msg('C-1', 'guest', t('09:00')), msg('C-1', 'agent', s(t('09:00'), 4)), msg('C-1', 'agent', s(t('09:00'), 60)),
      msg('C-2', 'guest', t('10:00')), msg('C-2', 'agent', s(t('10:00'), 3), 'internal'), msg('C-2', 'colleague', s(t('10:00'), 90)),
      msg('C-3', 'guest', t('11:00')), msg('C-3', 'agent', s(t('11:00'), 9)),
      // a reply sent before the guest wrote is not an answer
      msg('C-4', 'agent', t('11:59')), msg('C-4', 'guest', t('12:00')),
      // older than 24 hours
      msg('C-5', 'guest', t('09:00', '2026-11-27')), msg('C-5', 'agent', s(t('09:00', '2026-11-27'), 1)),
    ]
    expect(overviewOf(rows, NOW).firstReplySeconds).toEqual({ median: 9, cases: 3 })
  })

  it('time to fix is opened to resolved, for cases resolved in the last 7 days and resolved now', () => {
    const rows = [
      ev('C-1', 'case_opened', t('09:00')), ev('C-1', 'case_resolved', t('10:30')),
      ev('C-2', 'case_opened', t('09:00')), ev('C-2', 'case_resolved', t('09:30')),
      // resolved, then a person reopened it: not fixed now
      ev('C-3', 'case_opened', t('09:00')), ev('C-3', 'case_resolved', t('09:10')), ev('C-3', 'needs_you', t('09:20')),
      // resolved 8 days ago
      ev('C-4', 'case_opened', t('09:00', '2026-11-20')), ev('C-4', 'case_resolved', t('10:00', '2026-11-20')),
    ]
    expect(overviewOf(rows, NOW).timeToFixMinutes).toEqual({ median: 90, cases: 2 })
  })

  it('has no medians without cases', () => {
    const o = overviewOf([], NOW)
    expect(o).toEqual({
      at: NOW.toISOString(),
      today: { opened: 0, withoutPerson: 0, resolved: 0, resolvedWithoutPerson: 0 },
      needsYouNow: 0,
      firstReplySeconds: { median: null, cases: 0 },
      timeToFixMinutes: { median: null, cases: 0 },
    })
  })
})

describe('the Berlin day', () => {
  it.each([
    ['winter', '2026-11-28T00:30:00+01:00', '2026-11-27T23:00:00.000Z'],
    ['summer', '2026-07-07T23:59:00+02:00', '2026-07-06T22:00:00.000Z'],
    ['late evening UTC that is already tomorrow in Berlin', '2026-11-28T23:30:00Z', '2026-11-28T23:00:00.000Z'],
  ])('starts at midnight Berlin time in %s', (_, at, expected) => {
    expect(startOfBerlinDay(new Date(at)).toISOString()).toBe(expected)
  })
})
