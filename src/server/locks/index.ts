// The locks seam: Arbio's pin pads (vendor_a, gates and house doors) and smart
// locks with batteries (vendor_b, apartment doors). There is no real vendor
// connection yet, so the app runs on a simulated adapter that starts from
// Arbio's smart_locks rows and is changed by the device reports the world
// player plays (battery critical at 18:30, unreachable at 23:46 in S02). A
// real vendor's adapter can replace it without changing doors or casework.
import type { Clock } from '../clock/index.ts'
import type { Pg } from '../postgres/index.ts'
import { simulate, type LockRecord } from './internal/simulation.ts'

export type { LockRecord } from './internal/simulation.ts'

/** What a lock can report, the same reports as the device.reported event. */
export type DeviceReport = 'battery_critical' | 'code_used' | 'unreachable'

export type LockStatus = {
  lockId: string
  name: string
  /** Pin pads run on mains power and have no battery; smart locks do. */
  kind: 'pinpad' | 'smart_lock'
  reachable: boolean
  /** Percent, null for a pin pad. */
  battery: number | null
  lastSeenAt: string | null
}

export type UnlockResult =
  | { ok: true; status: LockStatus }
  /** unreachable: the lock does not answer (offline, or its battery is dead). */
  | { ok: false; reason: 'unreachable' | 'unknown_lock' }

export type Locks = {
  /** The lock as it is now; null for an id no lock has. */
  status(lockId: string): Promise<LockStatus | null>
  /**
   * Opens the lock once, remotely. Fails when the lock does not answer: a dead
   * battery, or offline. Each opening costs a smart lock a little battery.
   * Who may ask is not checked here: that is the doors rules' job.
   */
  unlock(lockId: string): Promise<UnlockResult>
}

/** The simulated adapter: also plays device reports, the way a vendor's lock would change. */
export type SimulatedLocks = Locks & {
  /** The lock reports something: its state changes to match. Answers the new status. */
  play(lockId: string, report: DeviceReport): Promise<LockStatus | null>
  /** Every lock back to how it was before the first report or opening. */
  reset(): Promise<void>
}

/** Where the simulation keeps its locks: Arbio's smart_locks table, or memory in tests. */
export type LockStore = {
  load(lockId: string): Promise<LockRecord | null>
  save(record: LockRecord): Promise<void>
}

/**
 * The simulated adapter over a store. Its state is mirrored into smart_locks
 * (battery_level, status, last seen), so colleagues' screens and casework see
 * the lock the way a vendor sync would show it.
 */
export function simulatedLocks(deps: { store: LockStore; clock: Clock }): SimulatedLocks {
  const { store, clock } = deps
  const originals = new Map<string, LockRecord>()
  const load = async (lockId: string) => {
    const record = await store.load(lockId)
    if (record && !originals.has(lockId)) originals.set(lockId, record)
    return record
  }
  const change = async (lockId: string, step: Parameters<typeof simulate>[1]) => {
    const record = await load(lockId)
    if (!record) return null
    const next = simulate(record, step, clock.now())
    await store.save(next.record)
    return next
  }

  return {
    async status(lockId) {
      const record = await load(lockId)
      return record ? simulate(record, { kind: 'look' }, clock.now()).status : null
    },
    async unlock(lockId) {
      const next = await change(lockId, { kind: 'unlock' })
      if (!next) return { ok: false, reason: 'unknown_lock' }
      return next.opened ? { ok: true, status: next.status } : { ok: false, reason: 'unreachable' }
    },
    async play(lockId, report) {
      return (await change(lockId, { kind: 'report', report }))?.status ?? null
    },
    async reset() {
      for (const record of originals.values()) await store.save(record)
      originals.clear()
    },
  }
}

/** Arbio's smart_locks table as the simulation's store. */
export function databaseLockStore(pg: Pg): LockStore {
  return {
    async load(lockId) {
      const [row] = await pg.transaction(
        (tx) => tx<{ resource_id: string; name: string; provider: string; status: string; battery_level: number | null; last_seen: string | null }[]>`
          select resource_id, name, provider, status, battery_level, doc ->> 'lastSeenAt' as last_seen
          from smart_locks where resource_id = ${lockId}`,
      )
      if (!row) return null
      return {
        lockId: row.resource_id,
        name: row.name,
        kind: row.provider === 'vendor_b' ? 'smart_lock' : 'pinpad',
        online: row.status === 'online',
        battery: row.battery_level,
        lastSeenAt: row.last_seen,
      }
    },
    async save(record) {
      await pg.transaction(
        (tx) => tx`
          update smart_locks
          set status = ${record.online ? 'online' : 'offline'}, battery_level = ${record.battery},
              doc = doc || ${tx.json({ status: record.online ? 'online' : 'offline', batteryLevel: record.battery, lastSeenAt: record.lastSeenAt } as never)}
          where resource_id = ${record.lockId}`,
      )
    },
  }
}

/** A store in memory, for tests and for running without a database. */
export function memoryLockStore(records: LockRecord[]): LockStore {
  const locks = new Map(records.map((r) => [r.lockId, { ...r }]))
  return {
    load: async (lockId) => {
      const found = locks.get(lockId)
      return found ? { ...found } : null
    },
    save: async (record) => void locks.set(record.lockId, { ...record }),
  }
}
