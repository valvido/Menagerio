import { describe, expect, it } from 'vitest'
import { moveVerdict } from '../boardMoves'
import type { CaseActions } from '../caseActions'

const NONE: CaseActions = { heldBy: 'agent', takeOver: false, handBack: false, reply: false, answerDraft: false, openJob: false, callGuest: false, resolve: false }
const agentHolds: CaseActions = { ...NONE, takeOver: true, openJob: true, callGuest: true, resolve: true }
const iHold: CaseActions = { ...NONE, heldBy: 'me', handBack: true, reply: true, answerDraft: true, openJob: true, callGuest: true, resolve: true }

describe('dropping a case on the board', () => {
  it.each([
    ['into Needs you takes it over', 'agent', 'needs_you', agentHolds, { ok: true, event: 'staff.tookOver' }],
    ['into Agent handling hands it back', 'needs_you', 'agent', iHold, { ok: true, event: 'staff.handedBack' }],
    ['into Resolved today resolves it', 'team', 'resolved_today', agentHolds, { ok: true, event: 'staff.resolved' }],
  ] as const)('%s', (_, from, to, actions, verdict) => {
    expect(moveVerdict(from, to, actions)).toEqual(verdict)
  })

  it.each([
    ['onto its own column', 'agent', 'agent', agentHolds],
    ['into Waiting on a team, which follows its tickets', 'agent', 'team', agentHolds],
    ['into Waiting on the guest, which follows its tickets', 'needs_you', 'guest', iHold],
    ['out of Resolved today', 'resolved_today', 'needs_you', agentHolds],
    ['back to the agent when the agent already holds it', 'needs_you', 'agent', agentHolds],
    ['into Needs you when you already hold it', 'agent', 'needs_you', iHold],
    ['by a desk that may not talk to guests', 'agent', 'resolved_today', NONE],
  ] as const)('is refused %s, saying why', (_, from, to, actions) => {
    expect(moveVerdict(from, to, actions)).toEqual({ ok: false, why: expect.any(String) })
  })
})
