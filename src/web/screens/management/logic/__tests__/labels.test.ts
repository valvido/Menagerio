import { describe, expect, it } from 'vitest'
import type { CaseOutcome } from '../../../../../domain/events'
import { failureOf } from '../labels'
import { dueLabel } from '../time'

const outcome = (refused?: CaseOutcome['refused']): CaseOutcome => ({
  eventId: 'e1',
  repeated: false,
  replies: [],
  drafts: [],
  changed: { cases: [], jobs: [] },
  handedToPerson: [],
  ...(refused ? { refused } : {}),
})

describe('why a change did not go through', () => {
  it('is nothing when casework made the change', () => {
    expect(failureOf({ outcome: outcome() })).toBeNull()
  })

  it('is casework’s reason, as a sentence, when it refused', () => {
    expect(failureOf({ outcome: outcome({ code: 'conflict', reason: 'a colleague holds this job; they can hand it over' }) })).toBe(
      'A colleague holds this job; they can hand it over.',
    )
  })

  it('tells a signed out colleague to sign in again, and anything unknown as no connection', () => {
    expect([failureOf({ error: { reason: 'signed_out' } }), failureOf({ error: {} })]).toEqual([
      'You are signed out. Please sign in again.',
      'No connection to Arbio. Try again in a moment.',
    ])
  })
})

describe('due times', () => {
  const now = new Date('2026-11-28T18:00:00+01:00')
  it.each([
    ['2026-11-28T18:40:00+01:00', 'due in 40 min'],
    ['2026-11-28T20:15:00+01:00', 'due in 2 h 15 min'],
    ['2026-11-28T18:00:30+01:00', 'due now'],
    ['2026-11-28T17:48:00+01:00', '12 min overdue'],
  ])('%s is %s', (due, label) => {
    expect(dueLabel(due, now)).toBe(label)
  })
})
