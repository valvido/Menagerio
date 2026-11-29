// The rules for opening doors remotely and giving out the backup key
// (jury-technical-documentation/user-scenarios.md, scenario 1). Enforced here, in code, not
// only in the agent's instructions. Pure: the stay, the request and the time in,
// a decision out.
import type { Actor } from '../../../domain/events/index.ts'

/** The doors of a stay's check-in steps. */
export type DoorName = 'gate' | 'house_door' | 'apartment_door'

/** After this many remote openings in one stay, the next request goes to a person (Playbook: "opened a door remotely twice"). */
export const REMOTE_OPENINGS_PER_STAY = 2

/** What the rules need to know about the stay. */
export type StayForDoors = {
  reservationId: string
  /** Not cancelled, expired or no-show (GLOSSARY: current reservation). */
  current: boolean
  checkInAt: Date
  checkOutAt: Date
}

export type DoorRefusal =
  /** Not the signed-in guest of this reservation: an unverified contact, a colleague, another guest. */
  | 'not_the_guest'
  | 'not_current'
  | 'before_check_in'
  | 'after_check_out'
  /** The door is not on this stay's check-in steps, or has no lock that opens remotely. */
  | 'not_this_stays_door'
  | 'limit_reached'
  /** Backup key: no remote opening of this door failed, and its lock still answers. */
  | 'door_not_tried'
  /** Backup key: this unit has none, or nobody wrote down the key box code. */
  | 'no_backup'

export type DoorDecision = { ok: true } | { ok: false; reason: DoorRefusal }

const refuse = (reason: DoorRefusal): DoorDecision => ({ ok: false, reason })

/** Who and when: the signed-in guest of this current reservation, from check-in until check-out. */
function guestDuringStay(requester: Actor, stay: StayForDoors, now: Date): DoorDecision {
  if (requester.kind !== 'guest' || requester.reservationId !== stay.reservationId) return refuse('not_the_guest')
  if (!stay.current) return refuse('not_current')
  if (now < stay.checkInAt) return refuse('before_check_in')
  if (now >= stay.checkOutAt) return refuse('after_check_out')
  return { ok: true }
}

/**
 * May the agent open `door` remotely for `requester`? Only for the signed-in
 * guest of a current reservation, from check-in until check-out, only a door
 * on that stay's check-in steps, and only `REMOTE_OPENINGS_PER_STAY` times per
 * stay: after that a person decides.
 */
export function decideUnlock(input: {
  requester: Actor
  stay: StayForDoors
  /** The door's lock, when the door is on this stay's check-in steps and opens remotely. */
  lockId: string | null
  /** Remote openings that worked earlier in this stay. */
  openedThisStay: number
  /** A lower limit than REMOTE_OPENINGS_PER_STAY, e.g. a workflow's unlocks per stay. */
  limit?: number
  now: Date
}): DoorDecision {
  const who = guestDuringStay(input.requester, input.stay, input.now)
  if (!who.ok) return who
  if (!input.lockId) return refuse('not_this_stays_door')
  if (input.openedThisStay >= Math.min(REMOTE_OPENINGS_PER_STAY, input.limit ?? REMOTE_OPENINGS_PER_STAY)) return refuse('limit_reached')
  return { ok: true }
}

/**
 * May the agent give `requester` the key box code? The same who and when as
 * opening a door, and only once the door's lock failed: a remote opening of
 * it did not work, or the lock does not answer. Never as a first resort.
 */
export function decideBackupKey(input: {
  requester: Actor
  stay: StayForDoors
  /** How the last remote opening of the door in this stay ended, if one was tried. */
  lastAttempt: 'opened' | 'unreachable' | 'refused' | null
  /** Whether the door's lock answers now; null when it has none. */
  lockReachable: boolean | null
  hasBackup: boolean
  now: Date
}): DoorDecision {
  const who = guestDuringStay(input.requester, input.stay, input.now)
  if (!who.ok) return who
  const failed = input.lastAttempt === 'unreachable' || input.lockReachable === false
  if (!failed) return refuse('door_not_tried')
  if (!input.hasBackup) return refuse('no_backup')
  return { ok: true }
}

/**
 * One condition of a door rule, as the agent's live view shows it: "active
 * booking", "check-in window", "1st unlock this stay". Every condition is
 * checked, also after one failed, so the colleague sees all of them.
 */
export type RuleCheck = { check: 'guest' | 'booking' | 'window' | 'door' | 'limit' | 'lock_failed' | 'backup'; label: string; ok: boolean }

const ORDINAL = ['1st', '2nd', '3rd']
const nth = (n: number) => ORDINAL[n - 1] ?? `${n}th`

function whoAndWhen(requester: Actor, stay: StayForDoors, now: Date): RuleCheck[] {
  const before = now < stay.checkInAt
  return [
    { check: 'guest', label: 'signed-in guest of this booking', ok: requester.kind === 'guest' && requester.reservationId === stay.reservationId },
    { check: 'booking', label: stay.current ? 'active booking' : 'booking not active', ok: stay.current },
    {
      check: 'window',
      label: before ? 'before check-in' : now >= stay.checkOutAt ? 'after check-out' : 'check-in window',
      ok: !before && now < stay.checkOutAt,
    },
  ]
}

/** The conditions of opening a door remotely (decideUnlock), each with whether it holds. */
export function unlockChecks(input: Parameters<typeof decideUnlock>[0]): RuleCheck[] {
  const next = input.openedThisStay + 1
  const max = Math.min(REMOTE_OPENINGS_PER_STAY, input.limit ?? REMOTE_OPENINGS_PER_STAY)
  return [
    ...whoAndWhen(input.requester, input.stay, input.now),
    { check: 'door', label: input.lockId ? 'a door of this stay' : 'not a door of this stay', ok: Boolean(input.lockId) },
    {
      check: 'limit',
      label: next <= max ? `${nth(next)} unlock this stay` : `limit of ${max} unlocks this stay reached`,
      ok: next <= max,
    },
  ]
}

/** The conditions of giving out the backup key (decideBackupKey), each with whether it holds. */
export function backupKeyChecks(input: Parameters<typeof decideBackupKey>[0]): RuleCheck[] {
  const failed = input.lastAttempt === 'unreachable' || input.lockReachable === false
  return [
    ...whoAndWhen(input.requester, input.stay, input.now),
    { check: 'lock_failed', label: failed ? 'the lock failed' : 'the lock still answers', ok: failed },
    { check: 'backup', label: input.hasBackup ? 'key box code on file' : 'no key box code on file', ok: input.hasBackup },
  ]
}

/** The rule check in one line: "Remote unlock allowed: active booking, check-in window, 1st unlock this stay". */
export function ruleCheckLine(action: 'Remote unlock' | 'Backup key', checks: RuleCheck[]): string {
  const failing = checks.filter((c) => !c.ok)
  return failing.length
    ? `${action} not allowed: ${failing.map((c) => c.label).join(', ')}`
    : `${action} allowed: ${checks.map((c) => c.label).join(', ')}`
}

/** One colleague of a team, as people describes them. */
export type Colleague = { id: string; name: string; availability: string; phone: string | null }

/**
 * The colleague on call on `date` (YYYY-MM-DD, Berlin): someone whose
 * availability says they are on call, preferring one who names that day
 * ("On call Sat 28.11."). "On call this weekend: Sophie" names someone else
 * and does not count.
 */
export function onCallColleague(team: Colleague[], date: string): Colleague | null {
  const [, month, day] = date.split('-')
  const onCall = team.filter((c) => /\bon call\b/i.test(c.availability) && !/\bon call\b[^.]*:\s*\S/i.test(c.availability))
  const named = new RegExp(`\\b${Number(day)}\\.${Number(month)}\\.|\\b${day}\\.${month}\\.`)
  return onCall.find((c) => named.test(c.availability)) ?? onCall[0] ?? null
}

/** Guest Communication's night phone: the colleague whose availability says so. */
export function nightPhoneColleague(team: Colleague[]): Colleague | null {
  return team.find((c) => /\bnight phone\b/i.test(c.availability)) ?? null
}

/** A phone number as SMS needs it (E.164): "+49 171 39200 53" → "+491713920053". Null when it is not one. */
export function smsNumber(phone: string | null): string | null {
  const digits = phone?.replace(/[\s()/.-]/g, '') ?? ''
  return /^\+[1-9][0-9]{6,14}$/.test(digits) ? digits : null
}

/** The key box code in a note like "Backup keybox in bike room, code 2580 (changed 10/2026?)". */
export function keyBoxCodeIn(note: string | null): string | null {
  return note?.match(/key\s?-?box[^\n]*?\bcode\s*:?\s*(\d{3,8})\b/i)?.[1] ?? null
}
