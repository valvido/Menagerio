// Where the guest is on arrival night (package 17, design/screens/Demo-Arrive):
// at the gate, at the door, door opened, inside. From the guest's own lock log
// (their code used at each door, the agent opening a door remotely, a lock not
// answering), the backup key line in their chat, and whether they told us they
// are in. Pure: no React, no I/O.
import type { Database } from '../../../domain/db.types.ts'
import type { GuestStay } from '../../../domain/stay.ts'

export type LockLogRow = Pick<Database['public']['Tables']['lock_log']['Row'], 'id' | 'lock_id' | 'report' | 'occurred_at'>
type GuestEvent = { kind: string; occurred_at: string; visibility: string }
type Request = { guest_confirmed_at: string | null }

export type ArrivalStage = 'at_gate' | 'at_door' | 'door_opened' | 'inside'

/** opened: with the code, or by us remotely. key: the guest got the backup key for it. failed: the lock did not answer. */
export type DoorState = { name: string; state: 'opened' | 'key' | 'failed' | 'waiting'; how: 'code' | 'remote' | 'backup_key' | null; at: string | null }

export type Arrival = { stage: ArrivalStage; doors: DoorState[]; insideAt: string | null }

/** The arrival is over for this screen this long after the last thing that happened at the doors. */
export const ARRIVAL_SHOWN_MS = 12 * 3_600_000

const OPENED = new Set(['code_used', 'opened_remotely'])
const FAILED = new Set(['unreachable', 'remote_failed'])

/**
 * The guest's arrival, or null when nothing happened at their doors yet (or
 * long ago). The last door is the apartment door; doors before it that left no
 * trace count as passed once a later door has one.
 */
export function arrivalOf(input: {
  steps: GuestStay['checkInSteps']
  log: readonly LockLogRow[]
  events: readonly GuestEvent[]
  requests: readonly Request[]
  now: Date
}): Arrival | null {
  const log = [...input.log].filter((r) => OPENED.has(r.report) || FAILED.has(r.report)).sort((a, b) => Date.parse(a.occurred_at) - Date.parse(b.occurred_at) || a.id - b.id)
  if (log.length === 0) return null
  const first = log[0].occurred_at
  const key = input.events.find((e) => e.visibility === 'guest' && e.kind === 'backup_key_given' && Date.parse(e.occurred_at) >= Date.parse(first))
  const confirmed = input.requests
    .map((r) => r.guest_confirmed_at)
    .filter((at): at is string => at !== null && Date.parse(at) >= Date.parse(first))
    .sort()
  const latest = Math.max(Date.parse(log.at(-1)!.occurred_at), ...confirmed.map(Date.parse), key ? Date.parse(key.occurred_at) : 0)
  if (input.now.getTime() - latest > ARRIVAL_SHOWN_MS) return null

  const doors: DoorState[] = input.steps.map((step) => {
    const last = step.lockId ? log.filter((r) => r.lock_id === step.lockId).at(-1) : undefined
    if (!last) return { name: step.name, state: 'waiting', how: null, at: null }
    return OPENED.has(last.report)
      ? { name: step.name, state: 'opened', how: last.report === 'code_used' ? 'code' : 'remote', at: last.occurred_at }
      : { name: step.name, state: 'failed', how: null, at: last.occurred_at }
  })
  const lastDoor = doors.at(-1)
  if (key && lastDoor && lastDoor.state !== 'opened') Object.assign(lastDoor, { state: 'key', how: 'backup_key', at: key.occurred_at })
  // A door without a trace before one that has one: the guest got past it.
  const reached = doors.reduce((n, d, i) => (d.state !== 'waiting' ? i : n), -1)
  doors.forEach((d, i) => {
    if (i < reached && d.state === 'waiting') d.state = 'opened'
  })

  const insideAt = confirmed[0] ?? null
  const stage: ArrivalStage = insideAt
    ? 'inside'
    : lastDoor && (lastDoor.state === 'opened' || lastDoor.state === 'key')
      ? 'door_opened'
      : reached >= Math.max(1, doors.length - 2) || lastDoor?.state === 'failed'
        ? 'at_door'
        : 'at_gate'
  return { stage, doors, insideAt }
}

/** The stage in the guest's words. */
export const STAGE_LABEL: Record<ArrivalStage, string> = {
  at_gate: 'At the gate',
  at_door: 'At your door',
  door_opened: 'Door opened',
  inside: 'You’re in',
}
