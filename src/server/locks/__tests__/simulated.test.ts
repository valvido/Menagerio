import { describe, expect, it } from 'vitest'
import { fixedClock } from '../../clock/index.ts'
import { memoryLockStore, simulatedLocks, type LockRecord } from '../index.ts'

// The simulated locks: S02's apartment lock in Lindenhof Studio 11 on 9% at
// the snapshot, and the courtyard gate's pin pad without a battery.

const APARTMENT: LockRecord = { lockId: 'sml-a8eb8ee4c426', name: 'Lindenhof 11', kind: 'smart_lock', online: true, battery: 9, lastSeenAt: '2026-11-28T08:58:00.000Z' }
const GATE: LockRecord = { lockId: 'sml-66f47d830895', name: 'Lindenhof gate', kind: 'pinpad', online: true, battery: null, lastSeenAt: '2026-11-28T08:58:00.000Z' }

const setup = (records: LockRecord[] = [APARTMENT, GATE]) => {
  const clock = fixedClock('2026-11-28T18:30:00+01:00')
  return { clock, locks: simulatedLocks({ store: memoryLockStore(records), clock }) }
}

describe('simulated locks', () => {
  it('a reachable smart lock opens, and the opening costs it battery', async () => {
    const { locks } = setup()
    expect(await locks.unlock(APARTMENT.lockId)).toEqual({
      ok: true,
      status: { lockId: APARTMENT.lockId, name: 'Lindenhof 11', kind: 'smart_lock', reachable: true, battery: 8, lastSeenAt: '2026-11-28T17:30:00.000Z' },
    })
  })

  it('a pin pad opens and has no battery to drain', async () => {
    const { locks } = setup()
    await locks.unlock(GATE.lockId)
    expect(await locks.status(GATE.lockId)).toMatchObject({ reachable: true, battery: null })
  })

  it('battery critical leaves the lock on 5%, still reachable', async () => {
    const { locks } = setup()
    expect(await locks.play(APARTMENT.lockId, 'battery_critical')).toMatchObject({ reachable: true, battery: 5 })
  })

  it('after battery critical, unreachable means the battery died: the lock does not open', async () => {
    const { locks } = setup()
    await locks.play(APARTMENT.lockId, 'battery_critical')
    await locks.play(APARTMENT.lockId, 'unreachable')
    expect({ status: await locks.status(APARTMENT.lockId), unlock: await locks.unlock(APARTMENT.lockId) }).toEqual({
      status: expect.objectContaining({ reachable: false, battery: 0 }),
      unlock: { ok: false, reason: 'unreachable' },
    })
  })

  it('a lock on a good battery that goes offline keeps its battery and is back after its next report', async () => {
    const { locks } = setup()
    await locks.play(APARTMENT.lockId, 'unreachable')
    expect(await locks.status(APARTMENT.lockId)).toMatchObject({ reachable: false, battery: 9 })
    await locks.play(APARTMENT.lockId, 'code_used')
    expect(await locks.status(APARTMENT.lockId)).toMatchObject({ reachable: true, battery: 9 })
  })

  it('a lock drained by openings stops answering at 0%', async () => {
    const { locks } = setup([{ ...APARTMENT, battery: 1 }])
    expect((await locks.unlock(APARTMENT.lockId)).ok).toBe(true)
    expect(await locks.unlock(APARTMENT.lockId)).toEqual({ ok: false, reason: 'unreachable' })
  })

  it('an unknown lock is neither found nor opened', async () => {
    const { locks } = setup()
    expect({ status: await locks.status('sml-nope'), unlock: await locks.unlock('sml-nope'), play: await locks.play('sml-nope', 'unreachable') }).toEqual({
      status: null,
      unlock: { ok: false, reason: 'unknown_lock' },
      play: null,
    })
  })

  it('reset puts every lock back as it was before the first report', async () => {
    const { locks } = setup()
    await locks.play(APARTMENT.lockId, 'battery_critical')
    await locks.play(APARTMENT.lockId, 'unreachable')
    await locks.reset()
    expect(await locks.status(APARTMENT.lockId)).toMatchObject({ reachable: true, battery: 9, lastSeenAt: APARTMENT.lastSeenAt })
  })
})
