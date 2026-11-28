import { createClient } from '@supabase/supabase-js'
import { Hono } from 'hono'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { scriptedModel } from '../../agent/index.ts'
import { createCasework } from '../../casework/index.ts'
import { fixedClock } from '../../clock/index.ts'
import { createPg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createSessions } from '../../sessions/index.ts'
import { createServiceClient } from '../../supabase/index.ts'
import { eventRoutes } from '../events.ts'

// Runs against the local Supabase with Arbio's data loaded (npm run db:reset).
// Every request runs on a database that is rolled back afterwards.

try {
  process.loadEnvFile()
} catch {
  // No .env: use the real environment.
}

const DANIEL = { bookingCode: '5173388875', lastName: 'Okafor', reservationId: 'rsv-198d6c3f0eda' }
const ANNA = 'rsv-3eeb36b503f1'

const browserClient = () =>
  createClient(process.env.VITE_SUPABASE_URL!, process.env.VITE_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

const root = createPg()
const db = createServiceClient()
const sessions = createSessions({ db, clock: fixedClock() })
let guestToken: string
let anonymousToken: string
let aylinToken: string

beforeAll(async () => {
  // Two anonymous sessions for the whole file: Supabase allows few per hour per address.
  const unchecked = browserClient()
  anonymousToken = (await unchecked.auth.signInAnonymously()).data.session!.access_token

  const guest = browserClient()
  const { data } = await guest.auth.signInAnonymously()
  await sessions.signInGuest({ accessToken: data.session!.access_token, bookingCode: DANIEL.bookingCode, lastName: DANIEL.lastName })
  guestToken = (await guest.auth.refreshSession()).data.session!.access_token

  const staff = browserClient()
  const signedIn = await staff.auth.signInWithPassword({ email: 'aylin.demir@arbio.example', password: 'menagerio-demo' })
  aylinToken = signedIn.data.session!.access_token
})
afterAll(() => root.end())

/** Posts one body to POST /events and answers status and JSON, on a rolled-back database. */
async function post(body: unknown, token: string | null) {
  let answer: { status: number; body: Record<string, unknown> } | undefined
  await rolledBack(root, async (pg) => {
    const app = new Hono().route('/', eventRoutes({ sessions, casework: createCasework({ pg, model: scriptedModel }), clock: fixedClock('2026-11-28T22:10:00+01:00') }))
    const res = await app.request('/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
    answer = { status: res.status, body: (await res.json()) as Record<string, unknown> }
  })
  return answer!
}

const guestSaid = (reservationId: string) => ({
  id: `route-${Date.now()}`,
  type: 'guest.said',
  reservationId,
  text: 'Flight delayed, I will be there around 23:40.',
  channel: 'chat',
})

describe('POST /events', () => {
  it('a signed-in guest writes, and the answer is the outcome with the agent reply', async () => {
    const answer = await post(guestSaid(DANIEL.reservationId), guestToken)
    expect(answer).toEqual({
      status: 200,
      body: expect.objectContaining({
        repeated: false,
        replies: [{ reservationId: DANIEL.reservationId, text: expect.any(String) }],
      }),
    })
  })

  it('a colleague sends an event, and a refusal comes back in the outcome', async () => {
    const answer = await post({ id: 'route-takeover', type: 'staff.tookOver', caseId: 'C-1' }, aylinToken)
    expect(answer).toEqual({
      status: 200,
      body: expect.objectContaining({ eventId: 'route-takeover', refused: { code: 'not_found', reason: expect.any(String) } }),
    })
  })

  it.each([
    ['a guest speaking for another reservation', () => guestSaid(ANNA), () => guestToken],
    ['a colleague speaking as a guest', () => guestSaid(DANIEL.reservationId), () => aylinToken],
    ['a guest taking over a case', () => ({ id: 'x', type: 'staff.tookOver', caseId: 'C-2040' }), () => guestToken],
  ])('%s is forbidden', async (_, body, token) => {
    expect(await post(body(), token())).toEqual({ status: 403, body: { error: 'forbidden', issues: [expect.any(String)] } })
  })

  it.each([
    ['no token', () => null],
    ['a forged token', () => 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl'],
    ['an anonymous session that has not been checked as a guest', () => anonymousToken],
  ])('%s is not a session', async (_, token) => {
    expect(await post(guestSaid(DANIEL.reservationId), token())).toEqual({ status: 401, body: { error: 'invalid_session' } })
  })

  it.each([
    ['not JSON', 'hello'],
    ['an unknown event type', { id: 'x', type: 'guest.shouted' }],
    ['an event without an id', { type: 'staff.tookOver', caseId: 'C-2040' }],
  ])('%s is invalid', async (_, body) => {
    expect(await post(body, aylinToken)).toEqual({ status: 400, body: { error: 'invalid', issues: expect.any(Array) } })
  })
})
