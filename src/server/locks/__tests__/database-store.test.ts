import { afterAll, expect, it } from 'vitest'
import { fixedClock } from '../../clock/index.ts'
import { createPg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { databaseLockStore, simulatedLocks } from '../index.ts'

// The simulation over Arbio's smart_locks table, against the local database
// (npm run db:reset), rolled back.

const root = createPg()
afterAll(() => root.end())

it('reads Studio 11\'s lock from smart_locks and mirrors a dead battery back into it', () =>
  rolledBack(root, async (pg) => {
    const locks = simulatedLocks({ store: databaseLockStore(pg), clock: fixedClock('2026-11-28T23:46:00+01:00') })
    expect(await locks.status('sml-a8eb8ee4c426')).toMatchObject({ name: 'Lindenhof 11', kind: 'smart_lock', reachable: true, battery: 9 })
    await locks.play('sml-a8eb8ee4c426', 'battery_critical')
    await locks.play('sml-a8eb8ee4c426', 'unreachable')
    const [row] = await pg.transaction((tx) => tx`select status, battery_level, doc ->> 'batteryLevel' as doc_battery from smart_locks where resource_id = 'sml-a8eb8ee4c426'`)
    expect(row).toEqual({ status: 'offline', battery_level: 0, doc_battery: '0' })
  }))

it('the gate is a pin pad without a battery', () =>
  rolledBack(root, async (pg) => {
    const locks = simulatedLocks({ store: databaseLockStore(pg), clock: fixedClock() })
    expect(await locks.status('sml-66f47d830895')).toMatchObject({ kind: 'pinpad', reachable: true, battery: null })
  }))
