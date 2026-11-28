import { describe, expect, it } from 'vitest'
import type { JobUpdate } from '../../events/index.ts'
import { allowedChanges, isOverdue, updateByAgent, type AgentJobState } from '../index.ts'
import { caseStatus } from '../../cases/index.ts'

// The agent's updates to a job (its updateJob tool, and package 12a's "update a ticket" step).

const AT = '2026-11-28T11:20:00+01:00'
const PM_BERLIN = '9b16942684b928b98f33f5f4'
const GUEST_EXPERIENCE = 'b3ec11eccd4788afec67f392'
const JONAS = '8f743b3dd2a2a18bd68c8663'
const KOWALCZYK = 'b70fe5232d0d2703da973a5d'

const job = (over: Partial<AgentJobState> = {}): AgentJobState => ({
  id: 'J-5120',
  kind: 'repair',
  status: 'to_do',
  waitingFor: null,
  stage: null,
  handedToId: PM_BERLIN,
  heldById: null,
  dispatchedToId: null,
  bookedFor: null,
  decisionOptions: null,
  decision: null,
  ownerConsent: null,
  ownerChoice: null,
  reportedAt: null,
  checkedAt: null,
  urgency: 'medium',
  dueAt: '2026-11-28T18:00:00+01:00',
  ...over,
})

const patchOf = (j: AgentJobState, update: JobUpdate) => {
  const result = updateByAgent(j, update, AT)
  return result.ok ? result.patch : result.refusal.code
}

describe('what an update does', () => {
  it.each<[string, AgentJobState, JobUpdate, unknown]>([
    ['handing to another team leaves it for that team to take', job(), { kind: 'handTo', teamId: GUEST_EXPERIENCE }, { handedToId: GUEST_EXPERIENCE, heldById: null, stage: null }],
    ['raising to high makes it due in 2 hours from now', job(), { kind: 'urgency', urgency: 'high' }, { urgency: 'high', dueAt: '2026-11-28T12:20:00.000Z' }],
    ['raising to urgent makes it due at once', job(), { kind: 'urgency', urgency: 'urgent' }, { urgency: 'urgent', dueAt: '2026-11-28T10:20:00.000Z' }],
    ['lowering to low gives it 24 hours', job({ urgency: 'high' }), { kind: 'urgency', urgency: 'low' }, { urgency: 'low', dueAt: '2026-11-29T10:20:00.000Z' }],
    ['moving the due time sets it', job(), { kind: 'due', dueAt: '2026-11-30T08:00:00+01:00' }, { dueAt: '2026-11-30T07:00:00.000Z' }],
    [
      'cancelling closes it with the reason',
      job(),
      { kind: 'cancel', reason: 'The guest left early' },
      { status: 'cancelled', waitingFor: null, cancelledAt: AT, cancelReason: 'The guest left early' },
    ],
    [
      'closing work the agent finished itself marks it done and fixed',
      job(),
      { kind: 'close', report: 'The guest reset the router' },
      { status: 'done', waitingFor: null, outcome: 'fixed_on_site', report: 'The guest reset the router', reportedAt: AT },
    ],
    [
      'a move offered to the guest is cancelled when the guest found a place themselves, also though Central Ops holds it',
      job({ kind: 'move', status: 'waiting', waitingFor: 'guest', heldById: JONAS }),
      { kind: 'cancel', reason: 'The guest found a place' },
      { status: 'cancelled', waitingFor: null, cancelledAt: AT, cancelReason: 'The guest found a place' },
    ],
    [
      'a move the guest accepted is cancelled on the guest\'s word, also while Central Ops has it in hand',
      job({ kind: 'move', status: 'in_progress', heldById: JONAS, stage: 'accepted' }),
      { kind: 'cancel', reason: 'The guest stays after all' },
      { status: 'cancelled', waitingFor: null, cancelledAt: AT, cancelReason: 'The guest stays after all' },
    ],
    ['linking changes nothing on the job itself', job(), { kind: 'link', caseId: 'C-2041' }, {}],
  ])('%s', (_, j, update, expected) => {
    expect(patchOf(j, update)).toEqual(expected)
  })
})

describe('a colleague undoing what the agent did', () => {
  it.each<[string, AgentJobState]>([
    ['cancels a job an outside company was sent for', job({ status: 'waiting', waitingFor: 'parts', dispatchedToId: KOWALCZYK })],
    ['cancels a job a colleague holds', job({ heldById: JONAS, stage: 'accepted' })],
  ])('%s', (_, j) => {
    const result = updateByAgent(j, { kind: 'cancel', reason: 'Lena undid the agent\'s action' }, AT, 'colleague')
    expect(result.ok && result.patch.status).toBe('cancelled')
  })
})

describe('what the agent may not do', () => {
  it.each<[string, AgentJobState, JobUpdate, string]>([
    ['change a done job', job({ status: 'done' }), { kind: 'urgency', urgency: 'urgent' }, 'conflict'],
    ['change a cancelled job', job({ status: 'cancelled' }), { kind: 'handTo', teamId: GUEST_EXPERIENCE }, 'conflict'],
    ['cancel a cancelled job again', job({ status: 'cancelled' }), { kind: 'cancel', reason: 'again' }, 'conflict'],
    ['link a closed job', job({ status: 'done' }), { kind: 'link', caseId: 'C-2041' }, 'conflict'],
    ['hand to the team that has it', job(), { kind: 'handTo', teamId: PM_BERLIN }, 'conflict'],
    ['set the urgency it has', job(), { kind: 'urgency', urgency: 'medium' }, 'conflict'],
    ['move the due time into the past', job(), { kind: 'due', dueAt: '2026-11-28T11:00:00+01:00' }, 'conflict'],
    ['move the due time to when it is due already', job(), { kind: 'due', dueAt: '2026-11-28T17:00:00Z' }, 'conflict'],
    ['close a job a colleague holds', job({ heldById: JONAS, stage: 'accepted' }), { kind: 'close', report: 'done' }, 'not_allowed'],
    ['close a job an outside company works on', job({ dispatchedToId: KOWALCZYK }), { kind: 'close', report: 'done' }, 'conflict'],
    ['close a job waiting for a decision', job({ status: 'waiting', waitingFor: 'decision' }), { kind: 'close', report: 'done' }, 'conflict'],
    ['cancel a job a colleague holds', job({ heldById: JONAS, stage: 'accepted' }), { kind: 'cancel', reason: 'not needed' }, 'not_allowed'],
    ['cancel a job an outside company works on', job({ dispatchedToId: KOWALCZYK }), { kind: 'cancel', reason: 'not needed' }, 'conflict'],
    ['cancel a job waiting for the owner', job({ status: 'waiting', waitingFor: 'owner_consent' }), { kind: 'cancel', reason: 'not needed' }, 'conflict'],
    ['hand on a job a colleague holds', job({ heldById: JONAS, stage: 'accepted' }), { kind: 'handTo', teamId: GUEST_EXPERIENCE }, 'not_allowed'],
    ['hand on a job an outside company works on', job({ dispatchedToId: KOWALCZYK }), { kind: 'handTo', teamId: GUEST_EXPERIENCE }, 'conflict'],
    ['hand on a job waiting for a decision', job({ status: 'waiting', waitingFor: 'decision' }), { kind: 'handTo', teamId: GUEST_EXPERIENCE }, 'conflict'],
  ])('%s', (_, j, update, code) => {
    expect(patchOf(j, update)).toBe(code)
  })
})

describe('a cancelled job is closed', () => {
  it('is never overdue', () => {
    expect(isOverdue({ status: 'cancelled', dueAt: '2026-11-28T08:00:00+01:00' }, new Date(AT))).toBe(false)
  })

  it('no colleague can change it any more', () => {
    expect(allowedChanges(job({ status: 'cancelled' }), { kind: 'colleague', personId: JONAS, teamId: PM_BERLIN, role: 'management' })).toEqual([])
  })

  it('its case no longer waits for it: done and cancelled jobs leave the case waiting on the guest', () => {
    expect(caseStatus({ current: 'in_progress', jobs: ['done', 'cancelled'], guestConfirmed: false })).toBe('waiting_on_guest')
  })
})
