import { describe, expect, it } from 'vitest'
import {
  agentCompensation,
  compensationOptions,
  COMPENSATION_LIMITS,
  levelFor,
  mayDecide,
  reviewDeadline,
  reviewLine,
  sortQueue,
  waitsForFix,
  type CompensationFacts,
  type CompensationStay,
} from '../index.ts'

// Owen (S12): Lindenhof Loft 31, 10 to 14 November, 585.30 € paid, 121 € a night.
const OWEN: CompensationStay = { totalPaid: 585.3, nightlyRate: 121, arrival: '2026-11-10', departure: '2026-11-14' }
const coldNight: CompensationFacts = { reason: 'promise_not_kept', problem: 'No heat', coreFunction: true, nightsAffected: 1, askedPercent: 40, askedEur: null }

const SAT = new Date('2026-11-28T12:00:00+01:00')
const MON = new Date('2026-11-30T09:00:00+01:00')

describe('the options for a request', () => {
  it('for Owen: the cold night in full within Guest Communication limits, the 40% he asks above them, and a voucher', () => {
    expect(compensationOptions(coldNight, OWEN)).toEqual([
      { id: 'nights', kind: 'refund', amountEur: 121, label: expect.any(String), level: 'guest_communication' },
      { id: 'asked', kind: 'refund', amountEur: 234.12, label: expect.any(String), level: 'guest_experience' },
      { id: 'voucher', kind: 'voucher', amountEur: 121, label: expect.any(String), level: 'guest_communication' },
    ])
  })

  it('a missing core function refunds the nights in full, anything else half of them', () => {
    const amounts = (coreFunction: boolean) => compensationOptions({ ...coldNight, coreFunction, nightsAffected: 2, askedPercent: null }, OWEN).find((o) => o.id === 'nights')?.amountEur
    expect([amounts(true), amounts(false)]).toEqual([242, 121])
  })

  it('never more back than the guest paid, whatever they ask', () => {
    const options = compensationOptions({ ...coldNight, nightsAffected: 10, askedPercent: null, askedEur: 2000 }, OWEN)
    expect(options.filter((o) => o.kind === 'refund').map((o) => [o.id, o.amountEur, o.level])).toEqual([['nights', 585.3, 'senior']])
  })

  it('what the guest asks is not offered twice when it is the same as the nights', () => {
    expect(compensationOptions({ ...coldNight, askedPercent: null, askedEur: 121 }, OWEN).map((o) => o.id)).toEqual(['nights', 'voucher'])
  })

  it('without a nightly rate, what was paid is spread over the nights', () => {
    expect(compensationOptions({ ...coldNight, askedPercent: null }, { ...OWEN, nightlyRate: 0 }).map((o) => o.amountEur)).toEqual([146.32, 146.32])
  })

  it('no nights affected and nothing asked: only the voucher', () => {
    expect(compensationOptions({ ...coldNight, nightsAffected: 0, askedPercent: null }, OWEN).map((o) => o.id)).toEqual(['voucher'])
  })
})

describe('the limits', () => {
  it.each([
    ['a small amount', 100, 1000, 'guest_communication'],
    ['exactly Guest Communication’s cap', COMPENSATION_LIMITS.guestCommunication.maxEur, 1000, 'guest_communication'],
    ['one euro above its cap', COMPENSATION_LIMITS.guestCommunication.maxEur + 1, 1000, 'guest_experience'],
    ['more than a quarter of a cheap stay', 80, 300, 'guest_experience'],
    ['more than half the stay', 160, 300, 'senior'],
    ['above Guest Experience’s cap', 501, 5000, 'senior'],
  ])('%s', (_, amount, paid, level) => {
    expect(levelFor(amount, paid)).toBe(level)
  })
})

describe('who decides', () => {
  it.each([
    ['Guest Experience, within its limits, on a weekday', 'guest_experience', 'guest_experience', MON, true],
    ['Guest Experience at the weekend too', 'guest_experience', 'guest_communication', SAT, true],
    ['nobody on the desk above Guest Experience limits', 'guest_experience', 'senior', MON, false],
    ['Guest Communication at the weekend, within its limits', 'guest_communication', 'guest_communication', SAT, true],
    ['not Guest Communication at the weekend above its limits', 'guest_communication', 'guest_experience', SAT, false],
    ['not Guest Communication on a weekday', 'guest_communication', 'guest_communication', MON, false],
    ['nobody without an admin desk', null, 'guest_communication', SAT, false],
  ] as const)('%s', (_, desk, level, at, ok) => {
    expect(mayDecide(desk, level, at).ok).toBe(ok)
  })

  it('Sunday night late in Berlin is still the weekend, Monday 00:30 is not', () => {
    const sunday = new Date('2026-11-29T23:30:00+01:00')
    const monday = new Date('2026-11-30T00:30:00+01:00')
    expect([mayDecide('guest_communication', 'guest_communication', sunday).ok, mayDecide('guest_communication', 'guest_communication', monday).ok]).toEqual([true, false])
  })
})

describe('the review window', () => {
  it('Airbnb: 14 days after check-out, so Owen’s ends today', () => {
    expect([reviewDeadline('airbnbOfficial', '2026-11-14'), reviewLine('airbnbOfficial', '2026-11-14', '2026-11-28')]).toEqual(['2026-11-28', 'Airbnb · review window ends today'])
  })

  it.each([
    ['bookingcom', '2026-12-01', '2026-11-28', 'Booking.com · review window ends in 31 days'],
    ['airbnbOfficial', '2026-11-14', '2026-11-27', 'Airbnb · review window ends tomorrow'],
    ['airbnbOfficial', '2026-11-01', '2026-11-28', 'Airbnb · review window closed'],
    ['direct', '2026-11-14', '2026-11-28', 'Direct · no review window'],
  ])('%s, left %s, seen %s', (channel, departure, today, line) => {
    expect(reviewLine(channel, departure, today)).toBe(line)
  })
})

describe('the queue', () => {
  it('waiting first, the review window that closes first on top; decided ones latest first', () => {
    const row = (id: string, status: 'waiting' | 'decided', review_deadline: string | null, created_at: string, decided_at: string | null = null) => ({ id, status, review_deadline, created_at, decided_at })
    const sorted = sortQueue([
      row('done-early', 'decided', '2026-11-28', '2026-11-20', '2026-11-27T10:00:00Z'),
      row('no-window', 'waiting', null, '2026-11-20'),
      row('later', 'waiting', '2026-12-29', '2026-11-28'),
      row('owen', 'waiting', '2026-11-28', '2026-11-28'),
      row('done-late', 'decided', null, '2026-11-20', '2026-11-28T10:00:00Z'),
    ])
    expect(sorted.map((r) => r.id)).toEqual(['owen', 'later', 'no-window', 'done-late', 'done-early'])
  })
})

describe('fix first, compensate second', () => {
  it.each([
    ['decide after the fix, not fixed yet', 'after_fix', null, true],
    ['decide after the fix, fixed', 'after_fix', '2026-11-28T17:00:00Z', false],
    ['a promise not kept, whatever the fix', 'promise_not_kept', null, false],
    ['a guest who left the flat', 'left_flat', null, false],
  ] as const)('%s', (_, reason, fixedAt, waits) => {
    expect(waitsForFix(reason, fixedAt)).toBe(waits)
  })
})

describe('what the agent gives, standing in for Guest Communication', () => {
  const decide = (facts: Partial<CompensationFacts>, stay: CompensationStay = OWEN) => {
    const result = agentCompensation(compensationOptions({ ...coldNight, ...facts }, stay))
    return 'give' in result ? { give: result.give.id, amountEur: result.give.amountEur } : 'toDesk'
  }

  it.each([
    ['a named amount within the limits is given as asked', { askedPercent: null, askedEur: 60 }, { give: 'asked', amountEur: 60 }],
    ['a named amount above the limits goes to Guest Experience, never bargained down', { askedPercent: 40 }, 'toDesk'],
    ['nothing named: the nights affected, refunded within the limits', { askedPercent: null }, { give: 'nights', amountEur: 121 }],
    ['nights above the limits, nothing named: the voucher within them', { askedPercent: null, nightsAffected: 3 }, { give: 'voucher', amountEur: 121 }],
  ])('%s', (_, facts, expected) => {
    expect(decide(facts)).toEqual(expected)
  })

  it('a stay so expensive a night is above the limits goes to Guest Experience', () => {
    expect(decide({ askedPercent: null }, { totalPaid: 2000, nightlyRate: 400, arrival: '2026-11-10', departure: '2026-11-15' })).toBe('toDesk')
  })
})
