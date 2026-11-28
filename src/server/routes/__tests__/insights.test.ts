import { describe, expect, it } from 'vitest'
import type { Actor } from '../../../domain/events/index.ts'
import type { InsightsOverview } from '../../../domain/insights/index.ts'
import { fixedClock } from '../../clock/index.ts'
import type { Insights } from '../../insights/index.ts'
import { insightsRoutes } from '../insights.ts'

// Who may read the Overview numbers. Sessions and insights are stand-ins: the
// token check itself is tested in sessions, the numbers in insights.

const TOKENS: Record<string, Actor> = {
  aylin: { kind: 'colleague', personId: '919ae209cf23eb045146fd17', teamId: '6213096e4461829f8814e3d4', role: 'admin' },
  jonas: { kind: 'colleague', personId: '8f743b3dd2a2a18bd68c8663', teamId: '9b16942684b928b98f33f5f4', role: 'management' },
  guest: { kind: 'guest', reservationId: 'rsv-3eeb36b503f1' },
}
const sessions = { actorFor: async (token: string) => TOKENS[token] ?? null }
const NUMBERS = (at: Date): InsightsOverview => ({
  at: at.toISOString(),
  today: { opened: 3, withoutPerson: 2, resolved: 1, resolvedWithoutPerson: 1 },
  needsYouNow: 1,
  firstReplySeconds: { median: 4, cases: 3 },
  timeToFixMinutes: { median: 90, cases: 1 },
  source: 'memory',
})
const working: Insights = { sync: async () => 0, overview: async (now) => NUMBERS(now) }
const broken: Insights = { sync: async () => 0, overview: async () => Promise.reject(new Error('clickhouse down')) }
const clock = fixedClock('2026-11-28T18:00:00+01:00')

const get = async (insights: Insights, token?: string) => {
  const res = await insightsRoutes({ sessions, insights, clock }).request('/insights/overview', token ? { headers: { authorization: `Bearer ${token}` } } : {})
  return { status: res.status, body: await res.json() }
}

describe('GET /insights/overview', () => {
  it.each([
    ['no token', undefined, 401, { error: 'invalid_session' }],
    ['an unknown token', 'forged', 401, { error: 'invalid_session' }],
    ['a guest', 'guest', 403, { error: 'forbidden' }],
    ['Property Management', 'jonas', 403, { error: 'forbidden' }],
  ])('refuses %s', async (_, token, status, body) => {
    expect(await get(working, token)).toEqual({ status, body })
  })

  it('answers an admin the numbers at the server clock', async () => {
    expect(await get(working, 'aylin')).toEqual({ status: 200, body: NUMBERS(clock.now()) })
  })

  it('says unavailable when the event log cannot be read', async () => {
    expect(await get(broken, 'aylin')).toEqual({ status: 503, body: { error: 'unavailable' } })
  })
})
