import { describe, expect, it } from 'vitest'
import { lockLine, waitLine, type DoorLocks } from '../index.ts'

// Package 17: the lock data and the agent's wait, as one line each on the case's timeline.

const at = (time: string) => new Date(`2026-11-28T${time}:00+01:00`).toISOString()
const gate = (last: DoorLocks[number]['last']): DoorLocks[number] => ({ door: 'gate', lockId: 'sml-gate', kind: 'pinpad', reachable: true, battery: null, last })
const apartment = (over: Partial<DoorLocks[number]>): DoorLocks[number] => ({
  door: 'apartment_door',
  lockId: 'sml-apt',
  kind: 'smart_lock',
  reachable: true,
  battery: 5,
  last: null,
  ...over,
})

describe('the lock data line', () => {
  it.each([
    [
      'Daniel came through the gate, the apartment lock was not reached yet',
      [gate({ report: 'code_used', at: at('23:41') }), apartment({})],
      'Courtyard gate ✓ 23:41 · Apartment door: online, no code used yet, battery 5%',
    ],
    [
      'the apartment lock stopped answering at 23:46',
      [gate({ report: 'code_used', at: at('23:41') }), apartment({ reachable: false, battery: 0, last: { report: 'unreachable', at: at('23:46') } })],
      'Courtyard gate ✓ 23:41 · Apartment door: not reachable 23:46, battery 0%',
    ],
    [
      'a remote opening that worked counts as the door opening',
      [apartment({ battery: 4, last: { report: 'opened_remotely', at: at('23:48') } })],
      'Apartment door ✓ 23:48, battery 4%',
    ],
    ['a door with no smart lock', [{ door: 'house_door', lockId: null, kind: null, reachable: null, battery: null, last: null } as DoorLocks[number]], 'House door: no smart lock'],
    ['a lock that is offline with nothing in the log', [apartment({ reachable: false })], 'Apartment door: not reachable, battery 5%'],
  ])('%s', (_, doors, line) => {
    expect(lockLine(doors)).toBe(line)
  })
})

describe('the wait line', () => {
  it('names the night phone colleague and the minutes', () => {
    expect(waitLine({ forWhat: 'guest_inside', escalateAfterMs: 3 * 60_000, escalateTo: 'Marek Nowak' })).toBe(
      'Waiting for the guest to confirm “I’m in” · escalate to the night phone (Marek Nowak) after 3 min',
    )
  })
  it('without a night phone, Guest Communication takes over', () => {
    expect(waitLine({ forWhat: 'guest_inside', escalateAfterMs: 3 * 60_000, escalateTo: null })).toContain('escalate to Guest Communication after 3 min')
  })
})
