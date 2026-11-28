import { describe, expect, it } from 'vitest'
import { caseActions, type CaseActions } from '../caseActions'
import { AYLIN, LENA } from './rows'

const GC = { personId: AYLIN, desk: 'guest_communication' as const }
const GX = { personId: AYLIN, desk: 'guest_experience' as const }
const none = { takeOver: false, handBack: false, reply: false, answerDraft: false, openJob: false, callGuest: false }
const may = (heldBy: CaseActions['heldBy'], allowed: Partial<CaseActions>): CaseActions => ({ heldBy, ...none, ...allowed })

describe('what a colleague may do on a case', () => {
  it.each([
    ['a Needs you case: take over, call the guest, or hand work to a team', { status: 'needs_you', taken_over_by_id: null }, GC, may('agent', { takeOver: true, openJob: true, callGuest: true })],
    ['a case the agent works on: take over or call too', { status: 'in_progress', taken_over_by_id: null }, GC, may('agent', { takeOver: true, openJob: true, callGuest: true })],
    [
      'a case you took over: reply, answer drafts, call, hand back, open jobs',
      { status: 'in_progress', taken_over_by_id: AYLIN },
      GC,
      may('me', { handBack: true, reply: true, answerDraft: true, openJob: true, callGuest: true }),
    ],
    [
      'a case Lena took over: no answering or calling, so two people never talk to one guest, but Aylin may take it over from her',
      { status: 'in_progress', taken_over_by_id: LENA },
      GC,
      may('colleague', { takeOver: true, openJob: true }),
    ],
    ['a resolved case: read only', { status: 'resolved', taken_over_by_id: AYLIN }, GC, may('me', {})],
    ['Guest Experience never talks to the guest, but hands work to teams', { status: 'needs_you', taken_over_by_id: null }, GX, may('agent', { openJob: true })],
    ['someone at no desk may do nothing', { status: 'in_progress', taken_over_by_id: null }, { personId: AYLIN, desk: null }, may('agent', {})],
    [
      'an unverified contact has no chat: take it over and open jobs, but no replies or drafts',
      { status: 'needs_you', taken_over_by_id: null, reservation_resource_id: null },
      GC,
      may('agent', { takeOver: true, openJob: true }),
    ],
    [
      'an unverified contact you took over: nothing to hand back to the agent',
      { status: 'in_progress', taken_over_by_id: AYLIN, reservation_resource_id: null },
      GC,
      may('me', { openJob: true }),
    ],
  ] as const)('%s', (_, c, me, expected) => {
    expect(caseActions(c, me)).toEqual(expected)
  })
})
