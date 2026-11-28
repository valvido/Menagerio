import { describe, expect, it } from 'vitest'
import type { InsightsOverview } from '../../../../../domain/insights'
import { durationLabel, insightCards } from '../insights'

describe('durations on the Overview', () => {
  it.each([
    [null, '—'],
    [0, '0 s'],
    [9.4, '9 s'],
    [59.4, '59 s'],
    [59.6, '1 min'],
    [240, '4 min'],
    [3600, '1 h'],
    [5400, '1 h 30 min'],
  ])('%s seconds read %s', (seconds, expected) => {
    expect(durationLabel(seconds)).toBe(expected)
  })
})

const overview = (o: Partial<InsightsOverview> = {}): InsightsOverview => ({
  at: '2026-11-28T17:00:00.000Z',
  today: { opened: 52, withoutPerson: 41, resolved: 10, resolvedWithoutPerson: 8 },
  needsYouNow: 3,
  firstReplySeconds: { median: 9, cases: 40 },
  timeToFixMinutes: { median: 95, cases: 1 },
  source: 'memory',
  ...o,
})

describe('the insight cards', () => {
  it("show the agent's share, first reply and time to fix", () => {
    expect(insightCards(overview())).toEqual([
      { label: 'Handled by the agent today', value: '41 / 52', detail: '79% without a person' },
      { label: 'First reply', value: '9 s', detail: 'median, last 24 h · 40 cases' },
      { label: 'Time to fix', value: '1 h 35 min', detail: 'median, last 7 days · 1 case' },
    ])
  })

  it('say there is nothing yet instead of dividing by zero', () => {
    const empty = overview({
      today: { opened: 0, withoutPerson: 0, resolved: 0, resolvedWithoutPerson: 0 },
      firstReplySeconds: { median: null, cases: 0 },
      timeToFixMinutes: { median: null, cases: 0 },
    })
    expect(insightCards(empty).map((c) => [c.value, c.detail])).toEqual([
      ['0 / 0', 'No cases yet today'],
      ['—', 'No guest messages in 24 h'],
      ['—', 'Nothing resolved in 7 days'],
    ])
  })
})
