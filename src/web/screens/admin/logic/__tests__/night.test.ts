import { describe, expect, it } from 'vitest'
import type { CallRow } from '../calls'
import { nightCallOf } from '../night'

// Which call the night screen opens.

const MAREK = 'p-marek'
const call = (over: Partial<CallRow>): CallRow => ({
  id: 'call-1',
  case_id: 'C-1',
  reservation_resource_id: 'rsv-1',
  status: 'ringing',
  colleague_id: null,
  guest_language: 'en',
  rang_at: '2026-11-28T22:52:00Z',
  answered_at: null,
  ended_at: null,
  summary: null,
  routed_to_id: MAREK,
  ...over,
})

describe('the night screen opens', () => {
  it('the call you are on, before one ringing for you', () => {
    const live = call({ id: 'live', status: 'live', colleague_id: MAREK })
    expect(nightCallOf([call({ id: 'ringing' }), live], MAREK)).toBe(live)
  })

  it('the call ringing for you longest', () => {
    const early = call({ id: 'early', rang_at: '2026-11-28T22:40:00Z' })
    expect(nightCallOf([call({ id: 'late' }), early], MAREK)?.id).toBe('early')
  })

  it.each([
    ['a call ringing in the day, routed to nobody', call({ routed_to_id: null })],
    ['a call routed to another colleague', call({ routed_to_id: 'p-other' })],
    ['another colleague\'s live call', call({ status: 'live', colleague_id: 'p-other' })],
    ['an ended call', call({ status: 'ended' })],
  ])('not %s', (_, other) => {
    expect(nightCallOf([other], MAREK)).toBeNull()
  })

  it('the call asked for by id, also once it ended', () => {
    expect(nightCallOf([call({ id: 'x', status: 'ended' })], MAREK, 'x')?.id).toBe('x')
  })
})
