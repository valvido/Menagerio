import { describe, expect, it } from 'vitest'
import { outcomeForSender, type Actor, type CaseOutcome } from '../index.ts'

const ANNA = 'rsv-3eeb36b503f1'
const guest: Actor = { kind: 'guest', reservationId: ANNA }
const aylin: Actor = { kind: 'colleague', personId: '919ae209cf23eb045146fd17', teamId: '6213096e4461829f8814e3d4', role: 'admin' }

const outcome: CaseOutcome = {
  eventId: 'e-1',
  repeated: false,
  replies: [{ reservationId: ANNA, caseId: 'C-1', text: 'We are on it.' }],
  drafts: [{ caseId: 'C-1', draftId: 'd-1', text: 'Technician at 19:15, do not promise earlier.' }],
  changed: { cases: ['C-1'], jobs: [] },
  handedToPerson: [{ caseId: 'C-1', reason: 'guest_asked' }],
}

describe('what the sender sees of an outcome', () => {
  it('a guest never gets drafts or handovers, only replies and what changed', () => {
    expect(outcomeForSender(outcome, guest)).toEqual({ ...outcome, drafts: [], handedToPerson: [] })
  })

  it("a flat's owner gets only what changed and whether it was refused, never a guest's replies", () => {
    expect(outcomeForSender(outcome, { kind: 'owner', personId: '7744564f62565b04b93a2314' })).toEqual({ ...outcome, replies: [], drafts: [], handedToPerson: [] })
  })

  it('a colleague gets the whole outcome', () => {
    expect(outcomeForSender(outcome, aylin)).toEqual(outcome)
  })
})
