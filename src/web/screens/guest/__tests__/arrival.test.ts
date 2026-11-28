import { describe, expect, it } from 'vitest'
import { arrivalOf, ARRIVAL_SHOWN_MS, type LockLogRow } from '../arrival'

// Daniel's arrival at Lindenhof Studio 11 (S02): the courtyard gate, the front
// building door and the apartment door, one code for all three.

const GATE = 'sml-66f47d830895'
const HOUSE = 'sml-32265bcdf9fd'
const FLAT = 'sml-a8eb8ee4c426'
const step = (name: string, lockId: string | null) => ({ name, description: null, instructions: [], code: '481927', takesCode: true, lockId })
const STEPS = [step('Courtyard gate', GATE), step('Front building door', HOUSE), step('Apartment door', FLAT)]
const at = (time: string, day = '28') => new Date(`2026-11-${day}T${time}:00+01:00`).toISOString()
let id = 0
const row = (lock_id: string, report: string, time: string): LockLogRow => ({ id: ++id, lock_id, report, occurred_at: at(time) })
const gate = row(GATE, 'code_used', '23:41')
const house = row(HOUSE, 'code_used', '23:44')

const arrival = (log: LockLogRow[], more: { events?: { kind: string; occurred_at: string; visibility: string }[]; confirmed?: string | null; now?: string } = {}) =>
  arrivalOf({
    steps: STEPS,
    log,
    events: more.events ?? [],
    requests: [{ guest_confirmed_at: more.confirmed ?? null }],
    now: new Date(more.now ?? at('23:50')),
  })
const stage = (...args: Parameters<typeof arrival>) => arrival(...args)?.stage ?? null
const states = (...args: Parameters<typeof arrival>) => arrival(...args)?.doors.map((d) => [d.state, d.how])

describe('where the guest is on arrival', () => {
  it.each([
    ['nothing at the doors yet: no arrival to show', [], {}, null],
    ['through the gate', [gate], {}, 'at_gate'],
    ['through the house door, at the apartment door', [gate, house], {}, 'at_door'],
    ['the apartment lock does not answer: still at the door', [gate, house, row(FLAT, 'unreachable', '23:46')], {}, 'at_door'],
    ['we opened the apartment door remotely', [gate, house, row(FLAT, 'remote_failed', '23:46'), row(FLAT, 'opened_remotely', '23:48')], {}, 'door_opened'],
    ['the backup key after the lock failed counts as the door opened', [gate, house, row(FLAT, 'remote_failed', '23:47')], { events: [{ kind: 'backup_key_given', occurred_at: at('23:47'), visibility: 'guest' }] }, 'door_opened'],
    ['he told us he is in', [gate, house, row(FLAT, 'opened_remotely', '23:48')], { confirmed: at('23:49') }, 'inside'],
    ['a confirmation from an earlier request does not count', [gate], { confirmed: at('20:00') }, 'at_gate'],
    ['a battery report alone is no arrival', [row(FLAT, 'battery_critical', '18:30')], {}, null],
  ])('%s', (_, log, more, expected) => {
    expect(stage(log, more)).toBe(expected)
  })

  it('each door shows how it was passed: the code, remotely, or the backup key', () => {
    expect({
      remote: states([gate, house, row(FLAT, 'opened_remotely', '23:48')]),
      key: states([gate, house, row(FLAT, 'remote_failed', '23:47')], { events: [{ kind: 'backup_key_given', occurred_at: at('23:47'), visibility: 'guest' }] }),
      failed: states([gate, house, row(FLAT, 'unreachable', '23:46')]),
    }).toEqual({
      remote: [['opened', 'code'], ['opened', 'code'], ['opened', 'remote']],
      key: [['opened', 'code'], ['opened', 'code'], ['key', 'backup_key']],
      failed: [['opened', 'code'], ['opened', 'code'], ['failed', null]],
    })
  })

  it('a door that left no trace before one that did was passed', () => {
    expect(states([house])).toEqual([['opened', null], ['opened', 'code'], ['waiting', null]])
  })

  it(`is no longer shown ${ARRIVAL_SHOWN_MS / 3_600_000} hours after the last thing that happened`, () => {
    expect([stage([gate], { now: at('11:40', '29') }), stage([gate], { now: at('11:42', '29') })]).toEqual(['at_gate', null])
  })
})
