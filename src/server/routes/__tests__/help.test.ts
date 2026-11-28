import { createClient } from '@supabase/supabase-js'
import { Hono } from 'hono'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { CaseEvent, CaseOutcome } from '../../../domain/events/index.ts'
import type { Casework } from '../../casework/index.ts'
import { fixedClock } from '../../clock/index.ts'
import { createHelpdesk } from '../../helpdesk/index.ts'
import { createSessions, type AttemptLimits } from '../../sessions/index.ts'
import { createServiceClient } from '../../supabase/index.ts'
import { helpRoutes } from '../help.ts'

// POST /help, the "Can't get in?" chat. Real sign-in checks against the local
// Supabase with Arbio's data loaded (npm run db:reset); casework is a stand-in
// that records the events it gets (the casework tests cover what it does with them).

try {
  process.loadEnvFile()
} catch {
  // No .env: use the real environment.
}

const DANIEL = { bookingCode: '5173388875', lastName: 'Okafor', reservationId: 'rsv-198d6c3f0eda' }
const PROBLEM = 'The door code does not work and I am outside.'

let anonymousToken: string
let handled: CaseEvent[]
let app: Hono

/** Casework that answers with one changed case, C-2041, or refuses. */
const recording = (refuse = false): Casework => ({
  async handle(event) {
    handled.push(event)
    const outcome: CaseOutcome = { eventId: event.id, repeated: false, replies: [], drafts: [], changed: { cases: ['C-2041'], jobs: [] }, handedToPerson: [] }
    return refuse ? { ...outcome, changed: { cases: [], jobs: [] }, refused: { code: 'not_allowed', reason: 'this stay is over' } } : outcome
  },
})

const build = (opts: { limits?: AttemptLimits; handovers?: AttemptLimits; allHandovers?: AttemptLimits; refuse?: boolean } = {}) => {
  handled = []
  const clock = fixedClock()
  const sessions = createSessions({ db: createServiceClient(), clock, limits: opts.limits })
  app = new Hono().route('/', helpRoutes(createHelpdesk({ sessions, casework: recording(opts.refuse), clock, limits: opts.handovers, allLimits: opts.allHandovers })))
}

let n = 0
const post = (body: Record<string, unknown>, token: string | null = anonymousToken) =>
  app.request('/help', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ requestId: `request-${++n}`, problem: PROBLEM, ...body }),
  })

const answer = async (res: Response) => ({ status: res.status, body: await res.json() })

beforeAll(async () => {
  // One anonymous session for the whole file: Supabase allows few per hour per address.
  const browser = createClient(process.env.VITE_SUPABASE_URL!, process.env.VITE_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await browser.auth.signInAnonymously()
  if (error || !data.session) throw new Error(`anonymous sign-in failed: ${error?.message}`)
  anonymousToken = data.session.access_token
})

beforeEach(() => build())

describe('POST /help', () => {
  it('a guest whose booking code and last name check out is signed in, and their problem goes to casework with the reservation', async () => {
    const res = await answer(await post({ bookingCode: '5173 388 875', lastName: 'okafor' }))
    expect({ res, event: handled[0] }).toMatchObject({
      res: { status: 200, body: { status: 'signed_in', reservationId: DANIEL.reservationId } },
      event: {
        type: 'help.requested',
        actor: { kind: 'system', source: 'helpdesk' },
        problem: PROBLEM,
        reservationId: DANIEL.reservationId,
        signIn: 'matches',
        given: { lastName: 'okafor', bookingCode: '5173 388 875' },
      },
    })
  })

  it('a wrong code or name is not found, and nothing goes to casework', async () => {
    const res = await answer(await post({ bookingCode: DANIEL.bookingCode, lastName: 'Okafur' }))
    expect({ res, handled }).toEqual({ res: { status: 404, body: { error: 'not_found' } }, handled: [] })
  })

  it('with a phone or email it goes to a person, never signs in, and casework learns why sign-in failed', async () => {
    const res = await answer(await post({ bookingCode: DANIEL.bookingCode, lastName: 'Okafur', contact: '+49 151 2345678' }))
    expect({ res, event: handled[0] }).toMatchObject({
      res: { status: 200, body: { status: 'handed_to_person', caseId: 'C-2041' } },
      event: { type: 'help.requested', signIn: 'name_differs', nearReservationId: DANIEL.reservationId, given: { contact: '+49 151 2345678' } },
    })
    expect(handled[0]).not.toHaveProperty('reservationId')
  })

  it('the answer for a person never tells whether the booking code exists', async () => {
    const known = await answer(await post({ bookingCode: DANIEL.bookingCode, lastName: 'Okafur', contact: 'a@b.de' }))
    const unknown = await answer(await post({ bookingCode: '0000000000', lastName: 'Okafur', contact: 'a@b.de' }))
    expect({ known, unknown, checks: handled.map((e) => (e as { signIn: string }).signIn) }).toEqual({
      known: { status: 200, body: { status: 'handed_to_person', caseId: 'C-2041' } },
      unknown: { status: 200, body: { status: 'handed_to_person', caseId: 'C-2041' } },
      checks: ['name_differs', 'code_not_found'],
    })
  })

  it('the same request sent twice is one event id, so casework handles it once', async () => {
    const body = { requestId: 'same-request-1', contact: 'a@b.de' }
    await post(body)
    await post(body)
    expect(new Set(handled.map((e) => e.id)).size).toBe(1)
  })

  it('wrong codes count against the sign-in limit, as on the form', async () => {
    build({ limits: { maxFailures: 2, windowMs: 60_000 } })
    await post({ ...DANIEL, lastName: 'Wrong' })
    await post({ ...DANIEL, lastName: 'Wrong' })
    const res = await post(DANIEL)
    expect({ status: res.status, retryAfter: res.headers.get('retry-after') }).toEqual({ status: 429, retryAfter: '60' })
  })

  it('handing to a person is limited per session too', async () => {
    build({ handovers: { maxFailures: 2, windowMs: 60_000 } })
    const statuses = []
    for (let i = 0; i < 3; i++) statuses.push((await post({ contact: 'a@b.de' })).status)
    expect(statuses).toEqual([200, 200, 429])
  })

  it('handing to a person is limited over all sessions together, so fresh anonymous sessions cannot flood Needs you', async () => {
    build({ handovers: { maxFailures: 5, windowMs: 60_000 }, allHandovers: { maxFailures: 2, windowMs: 60_000 } })
    const statuses = []
    for (let i = 0; i < 3; i++) statuses.push((await post({ contact: 'a@b.de' })).status)
    expect(statuses).toEqual([200, 200, 429])
  })

  it('a stay casework refuses is a conflict', async () => {
    build({ refuse: true })
    expect(await answer(await post(DANIEL))).toEqual({ status: 409, body: { error: 'refused' } })
  })

  it.each([
    ['no token', null],
    ['a forged token', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl'],
  ])('%s is refused', async (_, token) => {
    expect(await answer(await post({ contact: 'a@b.de' }, token))).toEqual({ status: 401, body: { error: 'invalid_session' } })
  })

  it.each([
    ['no code and name to check, and no contact', {}],
    ['a contact that is neither a phone number nor an email', { contact: 'call me maybe' }],
    ['an empty problem', { problem: '  ' }],
    ['a missing request id', { requestId: undefined }],
    ['a problem that is far too long', { problem: 'x'.repeat(2001) }],
  ])('%s is a bad request', async (_, body) => {
    expect({ status: (await post(body)).status, handled }).toEqual({ status: 400, handled: [] })
  })
})
