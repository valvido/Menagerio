import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import type { Actor } from '../../../domain/events/index.ts'
import type { World } from '../../world/index.ts'
import { worldRoutes } from '../world.ts'

// Who may drive the world player, and how the time to play to is read.
// The sessions and the world stand in: tokens name the actor they carry.

const ACTORS: Record<string, Actor> = {
  admin: { kind: 'colleague', personId: '919ae209cf23eb045146fd17', teamId: '6213096e4461829f8814e3d4', role: 'admin' },
  management: { kind: 'colleague', personId: 'ee1603d1d91df0af67ac0065', teamId: '9b16942684b928b98f33f5f4', role: 'management' },
  guest: { kind: 'guest', reservationId: 'rsv-198d6c3f0eda' },
}

function setup() {
  const calls: unknown[] = []
  const state = { now: '2026-11-28T09:00:00.000Z', played: [], upcoming: [] }
  const world: World = {
    state: () => state,
    next: async (options) => (calls.push(['next', options]), null),
    playUntil: async (until, options) => (calls.push(['play', until.toISOString(), options]), []),
    reset: async () => (calls.push(['reset']), state),
  }
  const app = new Hono().route('/', worldRoutes({ sessions: { actorFor: async (token) => ACTORS[token] ?? null }, world }))
  const send = async (path: string, token: string | null, body?: unknown) => {
    const res = await app.request(path, {
      method: path === '/world' ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return res.status
  }
  return { calls, send }
}

describe('who may drive the world player', () => {
  it.each([
    ['an admin', 'admin', 200],
    ['Property Management', 'management', 403],
    ['a guest', 'guest', 403],
    ['a forged token', 'forged', 401],
    ['no token', null, 401],
  ])('%s: %s', async (_, token, status) => {
    const { send, calls } = setup()
    const statuses = [await send('/world', token), await send('/world/next', token), await send('/world/play', token, { until: '23:46' }), await send('/world/reset', token)]
    expect({ statuses, calls: calls.length }).toEqual({ statuses: [status, status, status, status], calls: status === 200 ? 3 : 0 })
  })
})

describe('what to play', () => {
  it.each([
    ['"23:46" is Saturday evening in Berlin', { until: '23:46' }, 200, [['play', '2026-11-28T22:46:00.000Z', { situation: undefined }]]],
    ['an ISO time reaches Sunday', { until: '2026-11-29T00:15:00+01:00', situation: 'S02' }, 200, [['play', '2026-11-28T23:15:00.000Z', { situation: 'S02' }]]],
    ['a time that is no time', { until: '25:00' }, 400, []],
    ['an unknown situation', { until: '23:46', situation: 'S99' }, 400, []],
    ['no time at all', {}, 400, []],
  ])('%s', async (_, body, status, calls) => {
    const { send, calls: made } = setup()
    expect({ status: await send('/world/play', 'admin', body), made }).toEqual({ status, made: calls })
  })

  it('next takes an empty body or one situation', async () => {
    const { send, calls } = setup()
    expect([await send('/world/next', 'admin'), await send('/world/next', 'admin', { situation: 'S02' }), await send('/world/next', 'admin', { situation: 'nope' })]).toEqual([200, 200, 400])
    expect(calls).toEqual([['next', {}], ['next', { situation: 'S02' }]])
  })
})
