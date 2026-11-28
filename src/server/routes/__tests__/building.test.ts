import { Hono } from 'hono'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Actor } from '../../../domain/events/index.ts'
import type { AnswerResult, Building, Colleague, FormResult, SendResult } from '../../building/index.ts'
import { fixedClock } from '../../clock/index.ts'
import { buildingRoutes, PUBLIC_LIMITS } from '../building.ts'

// The routes with a stand-in for the building module: who may send, how the
// module's answers become HTTP, and the public routes' rate limit.

const EMAIL = '0f6c5a8e-2a63-4a8b-9a7a-8a1b6c3d2e10'
const TOKEN = 'a'.repeat(43)
const JONAS: Actor = { kind: 'colleague', personId: '8f743b3dd2a2a18bd68c8663', teamId: '9b16942684b928b98f33f5f4', role: 'management' }
const ACTORS: Record<string, Actor> = {
  jonas: JONAS,
  aylin: { kind: 'colleague', personId: '919ae209cf23eb045146fd17', teamId: '6213096e4461829f8814e3d4', role: 'admin' },
  nadia: { kind: 'colleague', personId: '919ae209cf23eb045146fd18', teamId: '6213096e4461829f8814e3d5', role: 'finops' },
  anna: { kind: 'guest', reservationId: 'rsv-3eeb36b503f1' },
}

let sends: { by: Colleague; emailId: string; facts: unknown; appUrl: string }[]
let sendResult: SendResult
let formResult: FormResult
let answerResult: AnswerResult
let clock: ReturnType<typeof fixedClock>
let app: Hono

beforeEach(() => {
  sends = []
  sendResult = { ok: true, sentAt: '2026-11-28T15:40:00.000Z', to: 'notdienst@hv-lindenhof.example', subject: 'Notfall', replyUrl: null }
  formResult = { ok: false, state: 'unknown' }
  answerResult = { ok: true, told: 2 }
  clock = fixedClock('2026-11-28T16:40:00+01:00')
  const building: Building = {
    send: async (by, emailId, facts, appUrl) => {
      sends.push({ by, emailId, facts, appUrl })
      return sendResult
    },
    form: async () => formResult,
    answer: async () => answerResult,
  }
  const sessions = { actorFor: async (token: string) => ACTORS[token] ?? null }
  app = new Hono().route('/', buildingRoutes({ sessions, building, appUrl: null, limiterClock: clock }))
})

const send = (token?: string, init: { id?: string; body?: unknown; origin?: string } = {}) =>
  app.request(`/building-emails/${init.id ?? EMAIL}/send`, {
    method: 'POST',
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json', ...(init.origin ? { origin: init.origin } : {}) },
    body: JSON.stringify(init.body ?? {}),
  })
const reply = (method: 'GET' | 'POST', from = '203.0.113.7', body?: unknown) =>
  app.request(`/building/reply/${TOKEN}`, {
    method,
    headers: { 'x-forwarded-for': from, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
const answer = async (res: Response) => ({ status: res.status, body: await res.json() })

describe('POST /building-emails/:id/send', () => {
  it('sends as Property Management, with the reply link pointing at the app that asked', async () => {
    const res = await send('jonas', { body: { facts: { found: 'x' } }, origin: 'https://menagerio.example' })
    expect({ ...(await answer(res)), sends }).toEqual({
      status: 200,
      body: { sentAt: '2026-11-28T15:40:00.000Z', to: 'notdienst@hv-lindenhof.example', subject: 'Notfall', replyUrl: null },
      sends: [{ by: JONAS, emailId: EMAIL, facts: { found: 'x' }, appUrl: 'https://menagerio.example' }],
    })
  })

  it('lets an admin send it too', async () => {
    expect((await send('aylin')).status).toBe(200)
  })

  it.each([
    ['nobody signed in', undefined, 401],
    ['a guest', 'anna', 403],
    ['FinOps', 'nadia', 403],
  ])('refuses %s and sends nothing', async (_, token, status) => {
    expect({ status: (await send(token)).status, sends: sends.length }).toEqual({ status, sends: 0 })
  })

  it('refuses an id that is no email id', async () => {
    expect({ status: (await send('jonas', { id: 'not-a-uuid' })).status, sends: sends.length }).toEqual({ status: 404, sends: 0 })
  })

  it.each([
    [{ ok: false, code: 'conflict', reason: 'sent already' }, 409],
    [{ ok: false, code: 'invalid', reason: 'found: required' }, 400],
    [{ ok: false, code: 'not_found', reason: 'no such email' }, 404],
    [{ ok: false, code: 'unavailable', reason: 'resend 500' }, 502],
  ] as const)('answers %o with %i', async (result, status) => {
    sendResult = result
    expect(await answer(await send('jonas'))).toEqual({ status, body: { error: result.code, reason: result.reason } })
  })
})

describe('the public reply routes', () => {
  it('shows the form for a usable link', async () => {
    const form = { subject: 'Notfall', place: 'Lindenhof, Hinterhaus', problem: 'Keine Heizung', flats: 'Loft 31', since: 'Sa', sentAt: 'x', from: 'Arbio' }
    formResult = { ok: true, form }
    expect(await answer(await reply('GET'))).toEqual({ status: 200, body: { form } })
  })

  it.each([
    ['unknown', 404],
    ['expired', 410],
    ['answered', 410],
  ] as const)('says a link that is %s does not work (%i)', async (state, status) => {
    formResult = { ok: false, state }
    answerResult = { ok: false, state }
    expect([await answer(await reply('GET')), await answer(await reply('POST', undefined, { status: 'back_on', name: 'K.' }))]).toEqual([
      { status, body: { error: state === 'unknown' ? 'not_found' : state } },
      { status, body: { error: state === 'unknown' ? 'not_found' : state } },
    ])
  })

  it('takes an answer, and says what to fix in one that is not complete', async () => {
    const ok = await answer(await reply('POST', undefined, { status: 'back_on', name: 'K.' }))
    answerResult = { ok: false, state: 'invalid', issues: ['backOn: planned work needs the expected time'] }
    const invalid = await answer(await reply('POST', undefined, { status: 'planned', name: 'K.' }))
    expect([ok, invalid]).toEqual([
      { status: 200, body: { ok: true } },
      { status: 400, body: { error: 'invalid', issues: ['backOn: planned work needs the expected time'] } },
    ])
  })

  it(`allows ${PUBLIC_LIMITS.maxFailures} requests from one address in the window, then refuses until it has passed`, async () => {
    for (let i = 0; i < PUBLIC_LIMITS.maxFailures; i++) await (i % 2 ? reply('GET') : reply('POST', '203.0.113.7', { status: 'back_on', name: 'K.' }))
    const over = await reply('GET', '203.0.113.7')
    const other = await reply('GET', '198.51.100.2')
    clock.advance(PUBLIC_LIMITS.windowMs)
    const later = await reply('GET', '203.0.113.7')
    expect([over.status, over.headers.get('retry-after'), other.status, later.status]).toEqual([429, String(PUBLIC_LIMITS.windowMs / 1000), 404, 404])
  })
})
