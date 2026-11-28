import { Hono } from 'hono'
import { beforeEach, describe, expect, it } from 'vitest'
import type { CaseOutcome } from '../../../domain/events/index.ts'
import { timerRoutes } from '../timers.ts'

const SECRET = 'a-long-random-cron-secret'

// A stand-in for the timers: each tick reports two outcomes and is recorded,
// so a refused request can be seen to have ticked nothing.
let ticks: number
let app: Hono

beforeEach(() => {
  ticks = 0
  const timers = {
    tick: async () => {
      ticks += 1
      return [{}, {}] as CaseOutcome[]
    },
  }
  app = new Hono().route('/', timerRoutes({ timers, secret: SECRET }))
})

const tick = (authorization?: string) =>
  app.request('/timers/tick', { headers: authorization === undefined ? {} : { authorization } })

describe('GET /timers/tick', () => {
  it('ticks the timers for a scheduler that sends the secret', async () => {
    const res = await tick(`Bearer ${SECRET}`)
    expect({ status: res.status, body: await res.json(), ticks }).toEqual({ status: 200, body: { ticked: 2 }, ticks: 1 })
  })

  it.each([
    ['no authorization header', undefined],
    ['the wrong secret', 'Bearer not-the-secret'],
    ['the secret without Bearer', SECRET],
    ['the secret with something after it', `Bearer ${SECRET}x`],
    ['an empty bearer', 'Bearer '],
  ])('refuses %s and ticks nothing', async (_, authorization) => {
    const res = await tick(authorization)
    expect({ status: res.status, body: await res.json(), ticks }).toEqual({ status: 401, body: { error: 'unauthorized' }, ticks: 0 })
  })
})
