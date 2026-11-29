import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import type { Actor, Refusal } from '../../../domain/events'
import type { Calls } from '../../calls/index.ts'
import { callRoutes } from '../calls.ts'

// Who may use Live assist's call routes, and how a refusal from the calls
// module reaches the screen. What a call does is tested in src/server/calls.

const ACTORS: Record<string, Actor> = {
  marek: { kind: 'colleague', personId: 'p-1', teamId: 't-1', role: 'admin' },
  jonas: { kind: 'colleague', personId: 'p-2', teamId: 't-2', role: 'management' },
  anna: { kind: 'guest', reservationId: 'rsv-1' },
}
const sessions = { actorFor: async (token: string) => ACTORS[token] ?? null }
const CALL = '0f6c5a8e-2a63-4a8b-9a7a-8a1b6c3d2e10'
const LINE = { callId: CALL, room: 'a'.repeat(32), mode: 'direct', colleagueName: 'Marek' }

/** Calls that answer `result` to everything, and remember what they were asked. */
function fakeCalls(result: { ok: true } | { ok: false; refusal: Refusal }) {
  const asked: unknown[] = []
  const answer = async (...args: unknown[]) => {
    asked.push(args)
    return result.ok ? { ok: true, call: { id: CALL } } : result
  }
  const calls = { handle: async () => ({}), answer, dial: answer, say: answer, end: answer, setMode: answer, lineFor: async (reservationId: string) => (asked.push([reservationId]), LINE), shorter: async () => ({ ok: true, text: 'Short.' }), assist: async () => null } as unknown as Calls
  return { calls, asked }
}

async function post(calls: Calls, token: string | null, path: string, body?: unknown) {
  const app = new Hono().route('/', callRoutes({ sessions, calls }))
  const res = await app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: res.status, body: await res.json() }
}

describe('call routes', () => {
  it.each([
    ['no token', null, 401, 'invalid_session'],
    ['a guest', 'anna', 403, 'forbidden'],
    ['Property Management', 'jonas', 403, 'forbidden'],
  ])('%s may not answer a call', async (_, token, status, error) => {
    const { calls, asked } = fakeCalls({ ok: true })
    expect(await post(calls, token, `/calls/${CALL}/answer`)).toEqual({ status, body: { error } })
    expect(asked).toEqual([])
  })

  it('an admin says something on the call as themselves, or says the agent draft by its id', async () => {
    const { calls, asked } = fakeCalls({ ok: true })
    expect(await post(calls, 'marek', `/calls/${CALL}/say`, { id: 'turn-0001', text: 'He comes at 16:00.', draftId: '7a1c6b9e-1f5e-4c2b-9f0a-3d7e2b8c4a10' })).toEqual({ status: 200, body: { call: { id: CALL } } })
    expect(asked).toEqual([[ACTORS.marek, CALL, { id: 'turn-0001', text: 'He comes at 16:00.', draftId: '7a1c6b9e-1f5e-4c2b-9f0a-3d7e2b8c4a10' }]])
  })

  it.each([
    ['not_found', 404],
    ['not_allowed', 403],
    ['conflict', 409],
  ] as const)('a refusal %s answers %i with its reason', async (code, status) => {
    const { calls } = fakeCalls({ ok: false, refusal: { code, reason: 'why' } })
    expect(await post(calls, 'marek', `/calls/${CALL}/end`, { handBack: true })).toEqual({ status, body: { error: code, reason: 'why' } })
  })

  it.each([
    ['an empty text', `/calls/${CALL}/say`, { id: 'turn-0001', text: ' ' }],
    ['a turn id that is not an event id', `/calls/${CALL}/say`, { id: 'turn 1 / x', text: 'Hi' }],
    ['no handBack', `/calls/${CALL}/end`, {}],
  ])('%s is invalid', async (_, path, body) => {
    const { calls } = fakeCalls({ ok: true })
    expect(await post(calls, 'marek', path, body)).toMatchObject({ status: 400, body: { error: 'invalid' } })
  })

  it('a call id that is not one is not found', async () => {
    const { calls } = fakeCalls({ ok: true })
    expect(await post(calls, 'marek', '/calls/nope/answer')).toMatchObject({ status: 404 })
  })

  it('Call guest: an admin calls the guest of a case, as themselves; Property Management may not', async () => {
    const { calls, asked } = fakeCalls({ ok: true })
    expect(await post(calls, 'marek', '/calls', { caseId: 'C-2040' })).toEqual({ status: 200, body: { call: { id: CALL } } })
    expect(await post(calls, 'jonas', '/calls', { caseId: 'C-2040' })).toEqual({ status: 403, body: { error: 'forbidden' } })
    expect(await post(calls, 'marek', '/calls', { caseId: 'C-2040; drop' })).toMatchObject({ status: 400 })
    expect(asked).toEqual([[ACTORS.marek, 'C-2040']])
  })
})

async function get(calls: Calls, token: string | null, path: string) {
  const app = new Hono().route('/', callRoutes({ sessions, calls, iceServers: [{ urls: 'turn:relay.example:3478', username: 'u', credential: 'c' }] }))
  const res = await app.request(path, { headers: token ? { authorization: `Bearer ${token}` } : {} })
  return { status: res.status, body: await res.json() }
}

describe('voice to voice', () => {
  it('a guest gets the line of her own reservation, never another one', async () => {
    const { calls, asked } = fakeCalls({ ok: true })
    expect(await get(calls, 'anna', '/calls/mine')).toEqual({ status: 200, body: { line: LINE } })
    expect(asked).toEqual([['rsv-1']])
  })

  it.each([
    ['no token', null, 401, 'invalid_session'],
    ['an admin', 'marek', 403, 'forbidden'],
  ])('%s gets no guest line', async (_, token, status, error) => {
    const { calls, asked } = fakeCalls({ ok: true })
    expect(await get(calls, token, '/calls/mine')).toEqual({ status, body: { error } })
    expect(asked).toEqual([])
  })

  it.each([
    ['a guest', 'anna', 200],
    ['an admin', 'marek', 200],
    ['Property Management', 'jonas', 403],
    ['no token', null, 401],
  ])('%s asking how to connect: %i', async (_, token, status) => {
    const { calls } = fakeCalls({ ok: true })
    expect((await get(calls, token, '/calls/ice')).status).toBe(status)
  })

  it('the admin on the call switches it by mode; any other mode is invalid', async () => {
    const { calls, asked } = fakeCalls({ ok: true })
    expect(await post(calls, 'marek', `/calls/${CALL}/mode`, { mode: 'direct' })).toEqual({ status: 200, body: { call: { id: CALL } } })
    expect(asked).toEqual([[ACTORS.marek, CALL, 'direct']])
    expect((await post(calls, 'marek', `/calls/${CALL}/mode`, { mode: 'loud' })).status).toBe(400)
  })
})
