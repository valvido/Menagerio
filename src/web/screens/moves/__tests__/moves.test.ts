import { describe, expect, it } from 'vitest'
import { moveActions, movesFor, optionStates, type OfferRow } from '../moves'
import { aJob } from '../../admin/logic/__tests__/rows'

const CENTRAL_OPS = 'd615bfffe2e77d0a4438ee2d'
const FELIX = 'b98583a0916569eacd8924b7'
const felix = { personId: FELIX, teamId: CENTRAL_OPS, role: 'central_ops' as const }

const offer = (kind: 'hotel' | 'refund') => ({
  kind,
  from: '2026-11-28',
  to: '2026-11-29',
  title: kind === 'hotel' ? 'A hotel nearby for tonight' : 'Cancel 1 night and get 118 € back',
  details: 'Details for the guest.',
  ...(kind === 'refund' ? { amountEur: 118 } : {}),
})
const OPTIONS = [
  { id: 'hotel', label: 'Hotel', costEur: 150, needsOwnerConsent: false, offer: offer('hotel') },
  { id: 'refund', label: 'Refund', costEur: 118, needsOwnerConsent: false, offer: offer('refund') },
]
const moveJob = (over: Parameters<typeof aJob>[0]) =>
  aJob({ kind: 'move', handed_to_id: CENTRAL_OPS, status: 'waiting', waiting_for: 'decision', decision_options: OPTIONS, ...over })
const anOffer = (fields: Partial<OfferRow> & Pick<OfferRow, 'option_id' | 'status'>): OfferRow => ({
  id: `o-${fields.option_id}-${fields.status}`,
  case_id: 'C-2040',
  job_id: 'J-1',
  kind: 'hotel',
  unit_resource_id: null,
  nights_from: '2026-11-28',
  nights_to: '2026-11-29',
  amount_eur: null,
  title: 'A hotel nearby for tonight',
  details: 'Details',
  downgrade: null,
  answer_by: '2026-11-28T14:45:00+01:00',
  answered_at: null,
  created_at: '2026-11-28T13:45:00+01:00',
  ...fields,
})

describe('the Moves desk', () => {
  it('lists my team’s open move jobs, the ones needing a choice first', () => {
    const jobs = [
      moveJob({ id: 'J-1', waiting_for: 'guest', status: 'waiting', decision: 'hotel' }),
      moveJob({ id: 'J-2' }),
      moveJob({ id: 'J-3', status: 'done', waiting_for: null }),
      aJob({ id: 'J-4' }),
      moveJob({ id: 'J-5', handed_to_id: 'someone-else' }),
    ]
    expect(movesFor(jobs, CENTRAL_OPS).map((j) => j.id)).toEqual(['J-2', 'J-1'])
  })

  it('shows each option with where it stands with the guest', () => {
    const job = moveJob({ id: 'J-1' })
    const states = optionStates(job, [anOffer({ option_id: 'hotel', status: 'declined' })])
    expect(states.map((s) => [s.option.id, s.state])).toEqual([
      ['hotel', 'declined'],
      ['refund', 'available'],
    ])
  })

  it.each([
    ['an option nobody offered yet can be offered', [], 'refund', true],
    ['an option the guest declined cannot be offered again', [anOffer({ option_id: 'refund', status: 'declined' })], 'refund', false],
    ['nothing while the guest has an offer to answer', [anOffer({ option_id: 'hotel', status: 'open' })], 'refund', false],
  ])('%s', (_, offers, optionId, may) => {
    const job = moveJob({ id: 'J-1' })
    const state = optionStates(job, offers).find((s) => s.option.id === optionId)!.state
    expect(moveActions(job, felix, offers).canOffer(state)).toBe(may)
  })

  it('once the guest said yes, the colleague who offered it marks it done; another team cannot offer', () => {
    const accepted = moveJob({ id: 'J-1', status: 'in_progress', waiting_for: null, decision: 'hotel', held_by_id: FELIX, stage: 'accepted' })
    expect(moveActions(accepted, felix, []).canMarkDone).toBe(true)
    expect(moveActions(moveJob({ id: 'J-1' }), { personId: 'x', teamId: 'other-team', role: 'admin' as const }, []).canOffer('available')).toBe(false)
  })
})
