import { describe, expect, it } from 'vitest'
import type { Actor } from '../../../domain/events/index.ts'
import {
  backupKeyChecks,
  decideBackupKey,
  decideUnlock,
  keyBoxCodeIn,
  nightPhoneColleague,
  onCallColleague,
  REMOTE_OPENINGS_PER_STAY,
  ruleCheckLine,
  smsNumber,
  unlockChecks,
  type Colleague,
  type StayForDoors,
} from '../index.ts'

// The rules for opening doors remotely (scenario 1): Daniel's stay in
// Lindenhof Studio 11, check-in Sat 28 Nov 15:00, check-out Tue 1 Dec 11:00.

const DANIEL = 'rsv-198d6c3f0eda'
const STAY: StayForDoors = {
  reservationId: DANIEL,
  current: true,
  checkInAt: new Date('2026-11-28T15:00:00+01:00'),
  checkOutAt: new Date('2026-12-01T11:00:00+01:00'),
}
const LATE_EVENING = new Date('2026-11-28T23:47:00+01:00')
const daniel: Actor = { kind: 'guest', reservationId: DANIEL }
const otherGuest: Actor = { kind: 'guest', reservationId: 'rsv-3eeb36b503f1' }
const colleague: Actor = { kind: 'colleague', personId: '919ae209cf23eb045146fd17', teamId: '6213096e4461829f8814e3d4', role: 'admin' }
const lockSystem: Actor = { kind: 'system', source: 'lock' }

const unlock = (overrides: Partial<Parameters<typeof decideUnlock>[0]> = {}) =>
  decideUnlock({ requester: daniel, stay: STAY, lockId: 'sml-a8eb8ee4c426', openedThisStay: 0, now: LATE_EVENING, ...overrides })

describe('opening a door remotely', () => {
  it.each([
    ['the signed-in guest of the stay, in the evening of arrival', {}, { ok: true }],
    ['at check-in time exactly', { now: STAY.checkInAt }, { ok: true }],
    ['a minute before check-out', { now: new Date('2026-12-01T10:59:00+01:00') }, { ok: true }],
    ['another guest', { requester: otherGuest }, { ok: false, reason: 'not_the_guest' }],
    ['a colleague is not the guest the rule is for', { requester: colleague }, { ok: false, reason: 'not_the_guest' }],
    ['a lock report is nobody asking', { requester: lockSystem }, { ok: false, reason: 'not_the_guest' }],
    ['a cancelled reservation', { stay: { ...STAY, current: false } }, { ok: false, reason: 'not_current' }],
    ['before check-in', { now: new Date('2026-11-28T14:59:00+01:00') }, { ok: false, reason: 'before_check_in' }],
    ['at check-out time', { now: STAY.checkOutAt }, { ok: false, reason: 'after_check_out' }],
    ['a door that is not on the stay\'s check-in steps', { lockId: null }, { ok: false, reason: 'not_this_stays_door' }],
    ['one opening earlier in the stay', { openedThisStay: 1 }, { ok: true }],
    ['the limit of openings reached', { openedThisStay: REMOTE_OPENINGS_PER_STAY }, { ok: false, reason: 'limit_reached' }],
    ['who is checked before the limit', { requester: otherGuest, openedThisStay: 9 }, { ok: false, reason: 'not_the_guest' }],
  ])('%s', (_, overrides, expected) => {
    expect(unlock(overrides)).toEqual(expected)
  })

  it('the limit is two openings per stay, as the Playbook says', () => {
    expect(REMOTE_OPENINGS_PER_STAY).toBe(2)
  })
})

const backupKey = (overrides: Partial<Parameters<typeof decideBackupKey>[0]> = {}) =>
  decideBackupKey({ requester: daniel, stay: STAY, lastAttempt: 'unreachable', lockReachable: false, hasBackup: true, now: LATE_EVENING, ...overrides })

describe('giving the backup key', () => {
  it.each([
    ['after a remote opening found the lock unreachable', {}, { ok: true }],
    ['when the lock does not answer, even before an opening was tried', { lastAttempt: null }, { ok: true }],
    ['the last opening failed though the lock answers again now', { lockReachable: true }, { ok: true }],
    ['never as a first try while the lock answers', { lastAttempt: null, lockReachable: true }, { ok: false, reason: 'door_not_tried' }],
    ['not after the door was opened remotely', { lastAttempt: 'opened', lockReachable: true }, { ok: false, reason: 'door_not_tried' }],
    ['a refused opening is no failed lock', { lastAttempt: 'refused', lockReachable: true }, { ok: false, reason: 'door_not_tried' }],
    ['a unit without a backup key', { hasBackup: false }, { ok: false, reason: 'no_backup' }],
    ['never to another guest', { requester: otherGuest }, { ok: false, reason: 'not_the_guest' }],
    ['never before check-in', { now: new Date('2026-11-28T10:00:00+01:00') }, { ok: false, reason: 'before_check_in' }],
    ['never after check-out', { now: new Date('2026-12-01T12:00:00+01:00') }, { ok: false, reason: 'after_check_out' }],
  ])('%s', (_, overrides, expected) => {
    expect(backupKey(overrides as Partial<Parameters<typeof decideBackupKey>[0]>)).toEqual(expected)
  })
})

// Property Management Berlin and Guest Communication as people describes them.
const JONAS: Colleague = { id: 'j', name: 'Jonas Albrecht', availability: 'Mon to Fri. On call this weekend: Sophie', phone: '+49 171 39200 55' }
const SOPHIE: Colleague = { id: 's', name: 'Sophie Wendt', availability: 'On call Sat 28.11. and Sun 29.11. Has a car and the spare keys box.', phone: '+49 171 39200 53' }
const KATHARINA: Colleague = { id: 'k', name: 'Katharina Gruber', availability: 'Mon to Fri, on call this weekend', phone: null }
const MAREK: Colleague = { id: 'm', name: 'Marek Nowak', availability: 'Night phone 23:00 to 07:00, Fri to Sun', phone: '+49 30 23125 192' }
const LENA: Colleague = { id: 'l', name: 'Lena Hartmann', availability: 'Sat and Sun early shift 07:00 to 15:00 this week', phone: null }

describe('who is on call', () => {
  it.each([
    ['Sophie on Saturday 28 November, not Jonas who only names her', [JONAS, SOPHIE], '2026-11-28', 'Sophie Wendt'],
    ['Sophie on Sunday 29 November', [JONAS, SOPHIE], '2026-11-29', 'Sophie Wendt'],
    ['someone on call without a date', [KATHARINA], '2026-11-28', 'Katharina Gruber'],
    ['the one naming the day wins over one without a date', [KATHARINA, SOPHIE], '2026-11-28', 'Sophie Wendt'],
    ['nobody, when nobody is on call', [JONAS], '2026-11-28', null],
  ])('%s', (_, team, date, expected) => {
    expect(onCallColleague(team, date)?.name ?? null).toBe(expected)
  })

  it('the night phone is Marek', () => {
    expect(nightPhoneColleague([LENA, MAREK])?.name).toBe('Marek Nowak')
  })
})

describe('reading the records', () => {
  it.each([
    ['Studio 11\'s unit notes', 'Studio. The keypad is outside.\nBackup keybox in bike room, code 2580 (changed 10/2026?).', '2580'],
    ['the knowledge entry', 'Backup key: keybox in the bike room, code 1937.\n', '1937'],
    ['"key box" in two words', 'Key box at the door, code: 4411', '4411'],
    ['a note without a code', 'Backup keybox in bike room.', null],
    ['no note', null, null],
  ])('the key box code in %s', (_, note, expected) => {
    expect(keyBoxCodeIn(note)).toBe(expected)
  })

  it.each([
    ['+49 171 39200 53', '+491713920053'],
    ['+49 30 23125 192', '+493023125192'],
    ['0171 39200 53', null],
    [null, null],
  ])('%s as an SMS number is %s', (phone, expected) => {
    expect(smsNumber(phone)).toBe(expected)
  })
})

// Package 17: the rule check as the agent's live view shows it.
describe('the rule check, condition by condition', () => {
  const unlockInput = (overrides: Partial<Parameters<typeof decideUnlock>[0]> = {}) => ({
    requester: daniel,
    stay: STAY,
    lockId: 'sml-a8eb8ee4c426',
    openedThisStay: 0,
    now: LATE_EVENING,
    ...overrides,
  })
  const backupInput = (overrides: Partial<Parameters<typeof decideBackupKey>[0]> = {}) => ({
    requester: daniel,
    stay: STAY,
    lastAttempt: 'unreachable' as const,
    lockReachable: false,
    hasBackup: true,
    now: LATE_EVENING,
    ...overrides,
  })

  it.each([
    [{}],
    [{ requester: otherGuest }],
    [{ stay: { ...STAY, current: false } }],
    [{ now: new Date('2026-11-28T14:59:00+01:00') }],
    [{ now: STAY.checkOutAt }],
    [{ lockId: null }],
    [{ openedThisStay: 1 }],
    [{ openedThisStay: REMOTE_OPENINGS_PER_STAY }],
  ])('opening a door: the conditions all hold exactly when the rule allows it (%o)', (overrides) => {
    const input = unlockInput(overrides)
    expect(unlockChecks(input).every((c) => c.ok)).toBe(decideUnlock(input).ok)
  })

  it.each([
    [{}],
    [{ requester: colleague }],
    [{ lastAttempt: 'opened' as const, lockReachable: true }],
    [{ lastAttempt: null, lockReachable: false }],
    [{ hasBackup: false }],
  ])('the backup key: the conditions all hold exactly when the rule allows it (%o)', (overrides) => {
    const input = backupInput(overrides)
    expect(backupKeyChecks(input).every((c) => c.ok)).toBe(decideBackupKey(input).ok)
  })

  it.each([
    ['the first opening of the stay', 0, 'Remote unlock allowed: signed-in guest of this booking, active booking, check-in window, a door of this stay, 1st unlock this stay'],
    ['the second', 1, 'Remote unlock allowed: signed-in guest of this booking, active booking, check-in window, a door of this stay, 2nd unlock this stay'],
    ['past the limit, only what fails', REMOTE_OPENINGS_PER_STAY, `Remote unlock not allowed: limit of ${REMOTE_OPENINGS_PER_STAY} unlocks this stay reached`],
  ])('%s', (_, openedThisStay, line) => {
    expect(ruleCheckLine('Remote unlock', unlockChecks(unlockInput({ openedThisStay })))).toBe(line)
  })

  it('names every condition that fails, not only the first', () => {
    expect(ruleCheckLine('Remote unlock', unlockChecks(unlockInput({ requester: otherGuest, now: new Date('2026-11-28T14:00:00+01:00') })))).toBe(
      'Remote unlock not allowed: signed-in guest of this booking, before check-in',
    )
  })
})
