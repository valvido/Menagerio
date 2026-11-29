import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Ctx, EventOf } from './context.ts'
import { outcomeFor } from './outcome.ts'

const expireOffersMock = vi.fn()
const runDueMock = vi.fn()
const wakeAgentMock = vi.fn()
const insertEventMock = vi.fn()

vi.mock('./moves.ts', () => ({ expireOffers: (...args: unknown[]) => expireOffersMock(...args) }))
// No garage space waits for a payment in these cases.
vi.mock('./parking.ts', () => ({ parkingTimers: async () => 0 }))
vi.mock('./runtime.ts', () => ({ runDue: (...args: unknown[]) => runDueMock(...args) }))
vi.mock('./agent.ts', () => ({ wakeAgent: (...args: unknown[]) => wakeAgentMock(...args), openLockJob: vi.fn() }))
vi.mock('./store.ts', () => ({ insertEvent: (...args: unknown[]) => insertEventMock(...args) }))
// Package 17's wait for "I'm in": none is pending in these cases.
vi.mock('./waits.ts', () => ({ escalateWait: async () => false }))

import { timePassed } from './world.ts'

function makeCtx(caseRow: { status: string; reservation_resource_id: string }): Ctx<EventOf<'time.passed'>> {
  const tx = vi.fn(async () => [caseRow]) as unknown as Ctx['tx']
  return {
    tx,
    event: {
      id: 'timer:run:R-1:limit',
      at: '2026-11-28T15:00:00+01:00',
      actor: { kind: 'system', source: 'timer' },
      type: 'time.passed',
      caseId: 'C-100',
      reason: 'wait_over',
    },
    out: outcomeFor('timer:run:R-1:limit'),
    stamp: () => new Date('2026-11-28T15:00:00+01:00'),
    agent: {} as Ctx['agent'],
    wakes: [],
  }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('timePassed on a case', () => {
  it('still wakes a due workflow run when an offer expires on the same tick', async () => {
    expireOffersMock.mockResolvedValue(1)
    const wake = { runId: 'R-1', stepId: 'guest_inside', do: 'resume' as const, outcome: 'deadline' as const }
    runDueMock.mockResolvedValue({ wake, stepTitle: 'Guest confirms they are in' })

    const ctx = makeCtx({ status: 'waiting_on_guest', reservation_resource_id: 'rsv-1' })
    await timePassed(ctx)

    expect(expireOffersMock).toHaveBeenCalledTimes(1)
    expect(runDueMock).toHaveBeenCalledTimes(1)
    expect(wakeAgentMock).toHaveBeenCalledWith(ctx, {
      trigger: { kind: 'workflow_timer', stepTitle: 'Guest confirms they are in' },
      reservationId: 'rsv-1',
      caseId: 'C-100',
      run: wake,
    })
    expect(insertEventMock).not.toHaveBeenCalled()
  })

  it('does not write wait_over when an offer expired and no workflow run is due', async () => {
    expireOffersMock.mockResolvedValue(1)
    runDueMock.mockResolvedValue(null)

    const ctx = makeCtx({ status: 'waiting_on_guest', reservation_resource_id: 'rsv-1' })
    await timePassed(ctx)

    expect(runDueMock).toHaveBeenCalledTimes(1)
    expect(wakeAgentMock).not.toHaveBeenCalled()
    expect(insertEventMock).not.toHaveBeenCalled()
  })

  it('writes wait_over on a waiting_on_guest case when neither offer nor workflow run is due', async () => {
    expireOffersMock.mockResolvedValue(0)
    runDueMock.mockResolvedValue(null)

    const ctx = makeCtx({ status: 'waiting_on_guest', reservation_resource_id: 'rsv-1' })
    await timePassed(ctx)

    expect(insertEventMock).toHaveBeenCalledTimes(1)
    expect(ctx.out.build().changed.cases).toEqual(['C-100'])
  })
})
