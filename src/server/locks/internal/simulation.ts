// How a simulated lock behaves. Pure: a lock, one step, the time; the lock after it.

/** One lock as the simulation keeps it. */
export type LockRecord = {
  lockId: string
  name: string
  kind: 'pinpad' | 'smart_lock'
  /** Whether the lock's connection is up. A smart lock with an empty battery does not answer either way. */
  online: boolean
  battery: number | null
  lastSeenAt: string | null
}

export type Step =
  | { kind: 'look' }
  | { kind: 'unlock' }
  | { kind: 'report'; report: 'battery_critical' | 'code_used' | 'unreachable' }

/** What a critical battery report leaves in a smart lock, in percent (Arbio's S02: 5%). */
export const CRITICAL_BATTERY = 5
/** What one opening costs a smart lock's battery, in percent. */
export const BATTERY_PER_OPENING = 1

const reachable = (lock: LockRecord) => lock.online && (lock.kind === 'pinpad' || (lock.battery ?? 0) > 0)

const statusOf = (lock: LockRecord) => ({
  lockId: lock.lockId,
  name: lock.name,
  kind: lock.kind,
  reachable: reachable(lock),
  battery: lock.kind === 'pinpad' ? null : lock.battery,
  lastSeenAt: lock.lastSeenAt,
})

export function simulate(lock: LockRecord, step: Step, now: Date) {
  const seen = { ...lock, lastSeenAt: now.toISOString() }
  let record = lock
  let opened = false
  switch (step.kind) {
    case 'look':
      break
    case 'unlock':
      if (reachable(lock)) {
        opened = true
        record = lock.kind === 'smart_lock' ? { ...seen, battery: Math.max(0, (lock.battery ?? 0) - BATTERY_PER_OPENING) } : seen
      }
      break
    case 'report':
      switch (step.report) {
        case 'battery_critical':
          record = { ...seen, online: true, battery: Math.min(lock.battery ?? CRITICAL_BATTERY, CRITICAL_BATTERY) }
          break
        case 'code_used':
          record = { ...seen, online: true }
          break
        case 'unreachable':
          // A smart lock already on a critical battery has died; anything else lost its connection.
          record = { ...lock, online: false, battery: lock.kind === 'smart_lock' && (lock.battery ?? 0) <= CRITICAL_BATTERY ? 0 : lock.battery }
          break
      }
      break
  }
  return { record, opened, status: statusOf(record) }
}
