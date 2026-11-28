// What the agent's live view says about the locks and what the agent waits
// for (package 17), in one line each. Pure: the facts in, the line out.
import type { DoorName } from './rules.ts'

/** A line of the lock log: the lock reported it, or the agent opened it remotely. */
export type LockReport = 'code_used' | 'battery_critical' | 'unreachable' | 'opened_remotely' | 'remote_failed'

/** Each door of a stay as the agent saw it before acting. */
export type DoorLocks = {
  door: DoorName
  lockId: string | null
  kind: 'pinpad' | 'smart_lock' | null
  /** Whether the lock answers now; null without a lock. */
  reachable: boolean | null
  /** Percent, for a smart lock. */
  battery: number | null
  /** The last thing the lock log has for this stay at this door. */
  last: { report: LockReport; at: string } | null
}[]

const NAME: Record<DoorName, string> = { gate: 'Courtyard gate', house_door: 'House door', apartment_door: 'Apartment door' }

const hhmm = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))

/**
 * "Courtyard gate ✓ 23:41 · House door ✓ 23:44 · Apartment door: not reachable
 * 23:46, battery 0%". A door that opened (code or remotely) gets a tick; a lock
 * that failed says so with the time; a smart lock adds its battery.
 */
export function lockLine(doors: DoorLocks): string {
  return doors
    .map((d) => {
      const name = NAME[d.door]
      if (!d.lockId) return `${name}: no smart lock`
      const parts: string[] = []
      const last = d.last
      if (last && (last.report === 'code_used' || last.report === 'opened_remotely')) {
        const head = `${name} ✓ ${hhmm(last.at)}`
        if (d.reachable === false) parts.push('offline now')
        if (d.kind === 'smart_lock' && d.battery !== null) parts.push(`battery ${d.battery}%`)
        return parts.length ? `${head}, ${parts.join(', ')}` : head
      }
      if (last && (last.report === 'unreachable' || last.report === 'remote_failed')) parts.push(`not reachable ${hhmm(last.at)}`)
      else if (d.reachable === false) parts.push('not reachable')
      else parts.push(d.reachable ? 'online, no code used yet' : 'no code used yet')
      if (d.kind === 'smart_lock' && d.battery !== null) parts.push(`battery ${d.battery}%`)
      return `${name}: ${parts.join(', ')}`
    })
    .join(' · ')
}

/** "Waiting for the guest to confirm “I'm in” · escalate to the night phone (Marek Nowak) after 3 min". */
export function waitLine(input: { forWhat: 'guest_inside'; escalateAfterMs: number; escalateTo: string | null }): string {
  const minutes = Math.round(input.escalateAfterMs / 60_000)
  const to = input.escalateTo ? `the night phone (${input.escalateTo})` : 'Guest Communication'
  return `Waiting for the guest to confirm “I’m in” · escalate to ${to} after ${minutes} min`
}
