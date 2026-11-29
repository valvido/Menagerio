import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ALL_ON } from '../../../domain/agents/index.ts'
import type { CaseEvent } from '../../../domain/events/index.ts'
import type { Pg } from '../../postgres/index.ts'
import type { AgentDecision, AgentWake } from './agent.ts'
import type { Ctx } from './context.ts'

const guestSaidMock = vi.fn()
const prepareMock = vi.fn()
const applyMock = vi.fn()
const loadControlsMock = vi.fn()

vi.mock('./conversation.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('./conversation.ts')>()
  return { ...original, guestSaid: (...args: unknown[]) => guestSaidMock(...args) }
})
vi.mock('./agent.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('./agent.ts')>()
  return {
    ...original,
    prepare: (...args: unknown[]) => prepareMock(...args),
    apply: (...args: unknown[]) => applyMock(...args),
    fetchFor: vi.fn(async () => []),
  }
})
vi.mock('./control.ts', () => ({ loadControls: (...args: unknown[]) => loadControlsMock(...args) }))

import { handleEvent } from './handle.ts'

type StoredRow = { actor: string; id: string; type: string; outcome: unknown }

function fakePg() {
  const rows = new Map<string, StoredRow>()
  const key = (actor: string, id: string) => `${actor}::${id}`

  const makeTx = () => {
    const tx = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join('?').replace(/\s+/g, ' ').trim().toLowerCase()
      if (sql.startsWith('insert into handled_events')) {
        const [actor, id, type] = values as [string, string, string]
        const k = key(actor, id)
        if (rows.has(k)) return []
        rows.set(k, { actor, id, type, outcome: null })
        return [{ id }]
      }
      if (sql.startsWith('select outcome from handled_events')) {
        const [actor, id] = values as [string, string]
        const row = rows.get(key(actor, id))
        return row ? [{ outcome: structuredClone(row.outcome) }] : []
      }
      if (sql.startsWith('update handled_events set outcome')) {
        const [outcome, actor, id] = values as [unknown, string, string]
        const row = rows.get(key(actor, id))
        if (row) row.outcome = structuredClone(outcome)
        return []
      }
      // No earlier message of this guest is being worked on.
      if (sql.startsWith('select 1 from handled_events earlier')) return []
      throw new Error(`unexpected SQL in fakePg: ${sql}`)
    }) as unknown as {
      (strings: TemplateStringsArray, ...values: unknown[]): Promise<unknown[]>
      json: (v: unknown) => unknown
      savepoint: <T>(fn: (sp: unknown) => Promise<T>) => Promise<T>
    }
    tx.json = (v: unknown) => v
    tx.savepoint = async <T>(fn: (sp: unknown) => Promise<T>) => fn(tx)
    return tx
  }

  const pg = {
    transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(makeTx()),
  } as unknown as Pg

  return { pg, stored: (actor: string, id: string) => rows.get(key(actor, id))?.outcome as Record<string, unknown> | undefined }
}

const EVENT: CaseEvent = {
  id: 'evt-multi-1',
  at: '2026-11-28T10:00:00+01:00',
  actor: { kind: 'guest', reservationId: 'rsv-1' },
  type: 'guest.said',
  reservationId: 'rsv-1',
  channel: 'chat',
  text: 'The lock does not open.',
}

const WAKE_0: AgentWake = { trigger: { kind: 'guest_message', channel: 'chat', text: 'The lock does not open.' }, reservationId: 'rsv-1', caseId: 'C-1' }
const WAKE_1: AgentWake = { trigger: { kind: 'guest_message', channel: 'chat', text: 'The lock does not open.' }, reservationId: 'rsv-1', caseId: 'C-1', run: { runId: 'R-1', stepId: 'ask', do: 'resume' } }

function makeAgent(decideFn: () => Promise<[]>) {
  return {
    model: { name: 'stub', decide: decideFn },
    tools: [],
    stamps: (at: string) => () => new Date(at),
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  loadControlsMock.mockResolvedValue(ALL_ON)
  prepareMock.mockResolvedValue({ context: { case: { id: 'C-1' } }, partnerIds: [] })
  guestSaidMock.mockImplementation(async (ctx: Ctx) => {
    ctx.wakes.push(WAKE_0)
  })
})

describe('handleEvent multi-round persistence', () => {
  it('persists follow-up wakes between rounds so a retry after a round-1 failure resumes cleanly without stranding', async () => {
    const { pg, stored } = fakePg()
    let failRound1 = true
    prepareMock.mockImplementation(async (_tx: unknown, wake: AgentWake) => {
      if (wake.run && failRound1) {
        failRound1 = false
        throw new Error('simulated crash before round 1')
      }
      return { context: { case: { id: 'C-1' } }, partnerIds: [] }
    })

    const applied: string[] = []
    applyMock.mockImplementation(async (ctx: Ctx, decision: AgentDecision) => {
      if (!decision.wake.run) {
        applied.push('round-0')
        ctx.out.changedCase('C-1')
        ctx.out.replies.push({ reservationId: 'rsv-1', caseId: 'C-1', text: 'Step 0 reply' })
        ctx.wakes.push(WAKE_1)
      } else {
        applied.push('round-1')
        ctx.out.replies.push({ reservationId: 'rsv-1', caseId: 'C-1', text: 'Step 1 reply' })
      }
    })

    const agent = makeAgent(async () => [])

    // First attempt applies round 0, persists agentPending + agentRound=1, then fails before round 1.
    await expect(handleEvent(pg, agent, EVENT)).rejects.toThrow('simulated crash before round 1')
    expect(applied).toEqual(['round-0'])
    expect(stored('guest:rsv-1', EVENT.id)).toMatchObject({
      agentPending: [WAKE_1],
      agentRound: 1,
      replies: [{ reservationId: 'rsv-1', caseId: 'C-1', text: 'Step 0 reply' }],
    })

    // Retrying the same event resumes round 1, merges the outcomes, and clears agentPending.
    const retried = await handleEvent(pg, agent, EVENT)
    expect(applied).toEqual(['round-0', 'round-1'])
    expect(retried.repeated).toBe(true)
    expect(retried.replies.map((r) => r.text)).toEqual(['Step 0 reply', 'Step 1 reply'])
    expect(stored('guest:rsv-1', EVENT.id)).not.toHaveProperty('agentPending')
    expect(stored('guest:rsv-1', EVENT.id)).not.toHaveProperty('agentRound')
    expect(stored('guest:rsv-1', EVENT.id)).not.toHaveProperty('agentLease')
  })

  it('a copy of the event that arrives while the agent still works on it waits for that answer, and the model is not asked again', async () => {
    const { pg } = fakePg()
    let releaseFirstRound1!: () => void
    let round1Prepares = 0
    const firstReachedRound1 = new Promise<void>((resolve) => {
      prepareMock.mockImplementation(async (_tx: unknown, wake: AgentWake) => {
        if (wake.run) {
          round1Prepares += 1
          if (round1Prepares === 1) {
            resolve()
            await new Promise<void>((r) => {
              releaseFirstRound1 = r
            })
          }
        }
        return { context: { case: { id: 'C-1' } }, partnerIds: [] }
      })
    })

    const applied: string[] = []
    applyMock.mockImplementation(async (ctx: Ctx, decision: AgentDecision) => {
      if (!decision.wake.run) {
        applied.push('round-0')
        ctx.wakes.push(WAKE_1)
      } else {
        applied.push('round-1')
        ctx.out.replies.push({ reservationId: 'rsv-1', caseId: 'C-1', text: 'Done once' })
      }
    })

    const agent = makeAgent(async () => [])
    const first = handleEvent(pg, agent, EVENT)
    await firstReachedRound1

    // The copy (another server got the sender's retry) finds the first still at work and waits.
    let waits = 0
    const second = handleEvent(pg, agent, EVENT, { wait: () => new Promise((r) => setImmediate(() => (waits++, r()))) })
    await new Promise((r) => setImmediate(r))
    await new Promise((r) => setImmediate(r))
    const waitedBeforeRelease = waits > 0
    releaseFirstRound1()
    const [firstResult, secondResult] = await Promise.all([first, second])

    expect({ applied, round1Prepares, waitedBeforeRelease, first: [firstResult.repeated, firstResult.replies.map((r) => r.text)], second: [secondResult.repeated, secondResult.replies.map((r) => r.text)] }).toEqual({
      applied: ['round-0', 'round-1'],
      round1Prepares: 1,
      waitedBeforeRelease: true,
      first: [false, ['Done once']],
      second: [true, ['Done once']],
    })
  })

  it('a copy finishes the work itself once the first has given no sign for too long (its server died)', async () => {
    const { pg, stored } = fakePg()
    let prepares = 0
    prepareMock.mockImplementation(async () => {
      prepares += 1
      // The first attempt never comes back from the model.
      if (prepares === 1) await new Promise<void>(() => {})
      return { context: { case: { id: 'C-1' } }, partnerIds: [] }
    })
    applyMock.mockImplementation(async (ctx: Ctx) => {
      ctx.out.replies.push({ reservationId: 'rsv-1', caseId: 'C-1', text: 'Finished by the copy' })
    })
    let now = 1_000_000
    const timing = { now: () => now, leaseMs: 60_000, wait: async () => void (now += 20_000) }

    const agent = makeAgent(async () => [])
    void handleEvent(pg, agent, EVENT, timing)
    await new Promise((r) => setImmediate(r))
    const second = await handleEvent(pg, agent, EVENT, timing)

    expect({ replies: second.replies.map((r) => r.text), repeated: second.repeated, waitedMs: now - 1_000_000 }).toEqual({
      replies: ['Finished by the copy'],
      repeated: true,
      waitedMs: 60_000,
    })
    expect(stored('guest:rsv-1', EVENT.id)).not.toHaveProperty('agentLease')
  })

  it('clears agentPending once MAX_ROUNDS is reached so retries do not loop forever', async () => {
    const { pg, stored } = fakePg()
    let applyCount = 0
    applyMock.mockImplementation(async (ctx: Ctx) => {
      applyCount += 1
      ctx.wakes.push(WAKE_1)
    })

    const agent = makeAgent(async () => [])
    await handleEvent(pg, agent, EVENT)
    expect(applyCount).toBe(8)
    expect(stored('guest:rsv-1', EVENT.id)).not.toHaveProperty('agentPending')

    // A later retry does not run additional rounds.
    const again = await handleEvent(pg, agent, EVENT)
    expect(again.repeated).toBe(true)
    expect(applyCount).toBe(8)
  })
})
