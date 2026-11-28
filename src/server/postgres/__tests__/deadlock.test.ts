import { describe, expect, it } from 'vitest'
import { retryOnDeadlock } from '../index.ts'

// Two transactions that lock a case and a job in opposite orders can deadlock
// (Postgres 40P01): Postgres ends one of them. Each transaction in casework can
// run again safely (handled_events, agentPending), so the victim runs again.

const deadlock = () => Object.assign(new Error('deadlock detected'), { code: '40P01' })

describe('a transaction ended by a deadlock runs again', () => {
  it('a deadlock victim runs again and its answer comes back', async () => {
    let runs = 0
    const answer = await retryOnDeadlock(async () => {
      runs += 1
      if (runs === 1) throw deadlock()
      return 'applied'
    })
    expect({ answer, runs }).toEqual({ answer: 'applied', runs: 2 })
  })

  it('a transaction that waited past lock_timeout for a row another one holds runs again', async () => {
    let runs = 0
    const answer = await retryOnDeadlock(async () => {
      runs += 1
      if (runs === 1) throw Object.assign(new Error('canceling statement due to lock timeout'), { code: '55P03' })
      return 'applied'
    })
    expect({ answer, runs }).toEqual({ answer: 'applied', runs: 2 })
  })

  it('any other error is not retried', async () => {
    let runs = 0
    const failing = retryOnDeadlock(async () => {
      runs += 1
      throw Object.assign(new Error('unique violation'), { code: '23505' })
    })
    await expect(failing).rejects.toThrow('unique violation')
    expect(runs).toBe(1)
  })

  it('it gives up after three runs and passes the deadlock on', async () => {
    let runs = 0
    await expect(
      retryOnDeadlock(async () => {
        runs += 1
        throw deadlock()
      }),
    ).rejects.toMatchObject({ code: '40P01' })
    expect(runs).toBe(3)
  })
})
