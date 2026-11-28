import { describe, expect, it } from 'vitest'
import { urgentCardActions, type HeldStep } from '../caseActions'
import { agentOnlyCount, matchesSearch, needsYouToday, urgentNow } from '../cases'
import { nightsRange } from '../doubleBookings'
import { aCase, AYLIN, LENA, NOW } from './rows'

// NOW is Saturday 28 Nov 2026, 18:00 Berlin.
const needsYou = { status: 'needs_you' as const, needs_you_reason: 'rule' as const }
const GC = { personId: AYLIN, desk: 'guest_communication' as const }
const GX = { personId: AYLIN, desk: 'guest_experience' as const }

describe('Overview: Urgent now and Needs you today', () => {
  const cases = [
    // A late arrival who can't get in: urgent, handed to a person 14 min ago.
    aCase({ id: 'C-2040', ...needsYou, urgency: 'urgent', created_at: '2026-11-28T17:46:00+01:00' }),
    // High, due at 17:35: 25 min overdue.
    aCase({ id: 'C-1972', ...needsYou, urgency: 'high', created_at: '2026-11-28T15:35:00+01:00' }),
    // High, due at 19:12: still in time.
    aCase({ id: 'C-1971', ...needsYou, urgency: 'high', created_at: '2026-11-28T17:12:00+01:00' }),
    // Medium, due 23:00.
    aCase({ id: 'C-1980', ...needsYou, urgency: 'medium', created_at: '2026-11-28T09:00:00+01:00' }),
    // Urgent but resolved, and urgent but the agent still works on it.
    aCase({ id: 'C-1990', status: 'resolved', urgency: 'urgent', created_at: '2026-11-28T10:00:00+01:00', resolved_at: '2026-11-28T11:00:00+01:00' }),
    aCase({ id: 'C-1991', status: 'in_progress', urgency: 'urgent', created_at: '2026-11-28T10:00:00+01:00' }),
  ]

  it('a late arrival who can’t get in and an overdue high case are urgent now, the most overdue first', () => {
    expect(urgentNow(cases, NOW).map((c) => c.id)).toEqual(['C-1972', 'C-2040'])
  })

  it('the rest of the Needs you queue is for today, in queue order', () => {
    expect(needsYouToday(cases, NOW).map((c) => c.id)).toEqual(['C-1971', 'C-1980'])
  })

  it('a high case moves to Urgent now once it is past due', () => {
    const later = new Date('2026-11-28T19:30:00+01:00')
    expect({ urgent: urgentNow(cases, later).map((c) => c.id), today: needsYouToday(cases, later).map((c) => c.id) }).toEqual({
      urgent: ['C-1972', 'C-2040', 'C-1971'],
      today: ['C-1980'],
    })
  })

  it('resolved cases never show, even urgent and overdue', () => {
    const resolved = cases.map((c) => ({ ...c, status: 'resolved' as const }))
    expect([...urgentNow(resolved, NOW), ...needsYouToday(resolved, NOW)]).toEqual([])
  })
})

describe('Overview: the cases the agent handles on its own', () => {
  it('counts open cases nobody took over and the agent did not hand to a person', () => {
    const cases = [
      aCase({ id: 'C-1', status: 'in_progress' }),
      aCase({ id: 'C-2', status: 'waiting_on_guest' }),
      aCase({ id: 'C-3', status: 'in_progress', taken_over_by_id: LENA }),
      aCase({ id: 'C-4', ...needsYou }),
      aCase({ id: 'C-5', status: 'resolved' }),
    ]
    expect(agentOnlyCount(cases)).toBe(2)
  })
})

describe('Overview search', () => {
  const stay = { guestName: 'Daniel Okafor', unitName: 'Lindenhof Studio 11' }
  it.each([
    ['nothing typed keeps every case', '', true],
    ['the guest’s name, any case', 'daniel', true],
    ['the case id', 'c-2040', true],
    ['words from title and unit together', 'door lindenhof', true],
    ['a word that is nowhere', 'heating', false],
  ])('%s', (_, query, expected) => {
    expect(matchesSearch({ id: 'C-2040', title: 'Can’t get in at the house door' }, stay, query)).toBe(expected)
  })
})

describe('what an Urgent now card offers', () => {
  const lockedOut = aCase({ id: 'C-2040', ...needsYou, urgency: 'urgent' })
  const unlock: HeldStep = { id: 'h-1', case_id: 'C-2040', tool: 'unlockDoor', args: { door: 'house_door' }, status: 'held', created_at: '2026-11-28T17:50:00+01:00' }

  it('the agent’s held unlock comes first, then the key box code, the reply field and the call', () => {
    expect(urgentCardActions(lockedOut, GC, [unlock])).toEqual({
      primary: { kind: 'approve', actionId: 'h-1', label: 'Unlock house door now' },
      takeOver: false,
      keyBox: true,
      callGuest: true,
      write: true,
      atDoor: true,
    })
  })

  it('without a held step, taking over is the first action', () => {
    expect(urgentCardActions(lockedOut, GC, [{ ...unlock, status: 'approved' }, { ...unlock, case_id: 'C-1' }])).toEqual({
      primary: { kind: 'takeOver', label: 'Take over' },
      takeOver: false,
      keyBox: false,
      callGuest: true,
      write: true,
      atDoor: false,
    })
  })

  it('the newest held step wins, and with no key box button taking over is the second action', () => {
    const key: HeldStep = { ...unlock, id: 'h-2', tool: 'giveBackupKey', args: {}, created_at: '2026-11-28T17:55:00+01:00' }
    const offered = urgentCardActions(lockedOut, GC, [unlock, key])
    expect({ primary: offered.primary, takeOver: offered.takeOver, keyBox: offered.keyBox }).toEqual({
      primary: { kind: 'approve', actionId: 'h-2', label: 'Send key box code' },
      takeOver: true,
      keyBox: false,
    })
  })

  it('while a colleague holds the conversation, only taking over from them is offered', () => {
    expect(urgentCardActions({ ...lockedOut, taken_over_by_id: LENA }, GC, [unlock])).toEqual({
      primary: { kind: 'takeOver', label: 'Take over from colleague' },
      takeOver: false,
      keyBox: false,
      callGuest: false,
      write: false,
      atDoor: true,
    })
  })

  it('Guest Experience does not talk to guests: no actions and no reply field', () => {
    expect(urgentCardActions(lockedOut, GX, [unlock])).toEqual({ primary: null, takeOver: false, keyBox: false, callGuest: false, write: false, atDoor: true })
  })

  it('an unverified contact has no chat: take over, but no reply field or call', () => {
    expect(urgentCardActions({ ...lockedOut, reservation_resource_id: null }, GC, [])).toEqual({
      primary: { kind: 'takeOver', label: 'Take over' },
      takeOver: false,
      keyBox: false,
      callGuest: false,
      write: false,
      atDoor: false,
    })
  })
})

describe('double booking dates on the card', () => {
  it.each([
    ['in one month', '2026-12-04', '2026-12-06', '4–6 Dec'],
    ['across a month', '2026-11-30', '2026-12-02', '30 Nov–2 Dec'],
  ])('%s', (_, from, to, expected) => {
    expect(nightsRange(from, to)).toBe(expected)
  })
})
