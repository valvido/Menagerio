import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { Hono } from 'hono'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { fixedClock, type FixedClock } from '../../clock/index.ts'
import { createSessions, type AttemptLimits } from '../../sessions/index.ts'
import { createServiceClient } from '../../supabase/index.ts'
import { sessionRoutes } from '../session.ts'

// Runs against the local Supabase with Arbio's data loaded (npm run db:reset).

try {
  process.loadEnvFile()
} catch {
  // No .env: use the real environment.
}

const DANIEL = { bookingCode: '5173388875', lastName: 'Okafor', reservationId: 'rsv-198d6c3f0eda' }
const PAST = { bookingCode: '5173320245', lastName: 'Wiśniewska' } // completed, departed 9 Nov
const CANCELLED = { bookingCode: 'HMHUEEMCQH', lastName: 'Zhang' } // cancelled, would depart 9 Dec

const browserClient = () =>
  createClient(process.env.VITE_SUPABASE_URL!, process.env.VITE_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

const claims = (accessToken: string) =>
  JSON.parse(Buffer.from(accessToken.split('.')[1], 'base64url').toString()) as {
    is_anonymous: boolean
    app_metadata: Record<string, unknown>
  }

let guestBrowser: SupabaseClient
let anonymousToken: string
let clock: FixedClock
let app: Hono

const build = (limits?: AttemptLimits) => {
  clock = fixedClock()
  app = new Hono().route('/', sessionRoutes(createSessions({ db: createServiceClient(), clock, limits })))
}

const post = (body: unknown, token: string | null = anonymousToken) =>
  app.request('/session/guest', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  })

beforeAll(async () => {
  // One anonymous session for the whole file: Supabase allows few per hour per address.
  guestBrowser = browserClient()
  const { data, error } = await guestBrowser.auth.signInAnonymously()
  if (error || !data.session) throw new Error(`anonymous sign-in failed: ${error?.message}`)
  anonymousToken = data.session.access_token
})

beforeEach(() => build())

describe('POST /session/guest', () => {
  it('a guest with the right booking code and last name becomes the guest of that reservation', async () => {
    const res = await post({ bookingCode: DANIEL.bookingCode, lastName: 'okafor' })
    const { data } = await guestBrowser.auth.refreshSession()

    expect({ status: res.status, body: await res.json(), claims: claims(data.session!.access_token) }).toMatchObject({
      status: 200,
      body: { reservationId: DANIEL.reservationId },
      claims: { is_anonymous: true, app_metadata: { role: 'guest', reservation_id: DANIEL.reservationId } },
    })
  })

  it.each([
    ['a wrong booking code', { bookingCode: '5173388870', lastName: DANIEL.lastName }],
    ['a wrong last name', { bookingCode: DANIEL.bookingCode, lastName: 'Okafur' }],
    ['a stay that is over', PAST],
    ['a cancelled stay', CANCELLED],
  ])('%s gets the same not found answer', async (_, body) => {
    const res = await post(body)
    expect({ status: res.status, body: await res.json() }).toEqual({ status: 404, body: { error: 'not_found' } })
  })

  it('a staff account cannot become a guest', async () => {
    const staff = browserClient()
    const { data } = await staff.auth.signInWithPassword({
      email: 'aylin.demir@arbio.example',
      password: 'menagerio-demo',
    })
    const res = await post(DANIEL, data.session!.access_token)
    expect({ status: res.status, body: await res.json() }).toEqual({ status: 401, body: { error: 'invalid_session' } })
  })

  it.each([
    ['no token', null],
    ['a forged token', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl'],
  ])('%s is refused', async (_, token) => {
    const res = await post(DANIEL, token)
    expect({ status: res.status, body: await res.json() }).toEqual({ status: 401, body: { error: 'invalid_session' } })
  })

  it('an empty booking code is a bad request', async () => {
    const res = await post({ bookingCode: '  ', lastName: 'Okafor' })
    expect(res.status).toBe(400)
  })

  it('after too many wrong tries the session must wait, even with the right code, then may try again', async () => {
    build({ maxFailures: 2, windowMs: 60_000 })
    await post({ ...DANIEL, lastName: 'Wrong' })
    clock.advance(10_000)
    await post({ ...DANIEL, lastName: 'Wrong' })

    const blocked = await post(DANIEL)
    const blockedAnswer = { status: blocked.status, retryAfter: blocked.headers.get('retry-after'), body: await blocked.json() }

    clock.advance(50_001)
    const later = await post(DANIEL)

    expect({ blockedAnswer, later: later.status }).toEqual({
      blockedAnswer: { status: 429, retryAfter: '50', body: { error: 'too_many_attempts' } },
      later: 200,
    })
  })

  it('wrong tries sent all at once still count against the limit', async () => {
    build({ maxFailures: 2, windowMs: 60_000 })
    const answers = await Promise.all([1, 2, 3, 4].map(() => post({ ...DANIEL, lastName: 'Wrong' })))
    expect(answers.map((a) => a.status).sort()).toEqual([404, 404, 429, 429])
  })
})
