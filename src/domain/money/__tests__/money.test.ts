import { describe, expect, it } from 'vitest'
import { eur, openCounts, sortForDesk, stateLine, whenLine, type MoneyLine } from '../index.ts'

const TODAY = '2026-11-30' // Monday, Nadia closes the weekend
const item = (over: Partial<MoneyLine & { done_at: string | null }> = {}) => ({
  kind: 'payment' as const,
  status: 'open' as const,
  amount_eur: 352.02,
  reason: 'awaiting_charge',
  company: null,
  due_on: '2026-11-30',
  created_at: '2026-11-28T10:00:00Z',
  done_at: null,
  ...over,
})

describe('amounts', () => {
  it.each([
    [236, '236 €'],
    [40.5, '40.50 €'],
    [352.02, '352.02 €'],
    [0.1 + 0.2, '0.30 €'],
  ])('%s reads as %s', (amount, text) => {
    expect(eur(amount)).toBe(text)
  })
})

describe('the State column', () => {
  it('names what a booking still owes, and for a partial payment only the open rest', () => {
    expect([
      stateLine(item()),
      stateLine(item({ reason: 'partially_paid', amount_eur: 40 })),
      stateLine(item({ kind: 'refund', amount_eur: 236, reason: '2 nights, heating off' })),
      stateLine(item({ kind: 'invoice', amount_eur: 1001.9, company: 'Fennwick & Doyle' })),
    ]).toEqual([
      'Awaiting charge · 352.02 €',
      'Partially paid · 40 € open',
      'Refund · 236 € · 2 nights, heating off',
      'Invoice · Fennwick & Doyle · 1001.90 €',
    ])
  })
})

describe('the When column', () => {
  it.each([
    ['a payment for a guest arriving today', item(), 'arrives today'],
    ['a payment for a guest arriving tomorrow', item({ due_on: '2026-12-01' }), 'arrives tomorrow'],
    ['a payment for a guest arriving later', item({ due_on: '2026-12-03' }), 'arrives 3 Dec'],
    ['a payment for a guest already there', item({ due_on: '2026-11-28' }), 'arrived 28 Nov'],
    ['an invoice for a guest still there', item({ kind: 'invoice', due_on: '2026-12-01' }), 'leaves tomorrow'],
    ['an invoice for a guest who left', item({ kind: 'invoice', due_on: '2026-11-29' }), 'left yesterday'],
    ['a refund approved on Saturday', item({ kind: 'refund', due_on: null }), 'approved 28 Nov'],
    // 23:30 UTC on Sunday is already Monday in Berlin.
    ['a claim reported late Sunday night, Berlin time', item({ kind: 'deposit_claim', due_on: null, created_at: '2026-11-29T23:30:00Z' }), 'reported today'],
  ])('%s', (_, line, expected) => {
    expect(whenLine(line, TODAY)).toBe(expected)
  })
})

describe('the desk order', () => {
  it('puts open ones first, the earliest due first, then done ones latest first', () => {
    const rows = [
      item({ due_on: '2026-12-05', reason: 'later' }),
      item({ status: 'done', reason: 'done early', done_at: '2026-11-30T08:00:00Z' }),
      item({ kind: 'refund', due_on: null, created_at: '2026-11-29T09:00:00Z', reason: 'refund' }),
      item({ status: 'done', reason: 'done late', done_at: '2026-11-30T09:00:00Z' }),
      item({ due_on: '2026-11-28', reason: 'overdue' }),
    ]
    expect(sortForDesk(rows).map((r) => r.reason)).toEqual(['overdue', 'refund', 'later', 'done late', 'done early'])
  })

  it('counts only open ones, per kind', () => {
    expect(openCounts([item(), item({ status: 'done' }), item({ kind: 'refund' }), item({ kind: 'refund' })])).toEqual({
      payment: 1,
      refund: 2,
      deposit_claim: 0,
      invoice: 0,
    })
  })
})
