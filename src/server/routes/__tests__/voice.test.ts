import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import type { Actor } from '../../../domain/events'
import { fixedClock } from '../../clock/index.ts'
import { fixedVoice, voiceOff, type Voice } from '../../voice/index.ts'
import { voiceRoutes } from '../voice.ts'

// Sessions are given as a table of known tokens: who signs in is the sessions
// module's job (tested there); this route only decides who may have a pass.
const ACTORS: Record<string, Actor> = {
  guest: { kind: 'guest', reservationId: 'rsv-1' },
  guestAgain: { kind: 'guest', reservationId: 'rsv-1' }, // the same booking, signed in again
  otherGuest: { kind: 'guest', reservationId: 'rsv-2' },
  staff: { kind: 'colleague', personId: 'p-1', teamId: 't-1', role: 'admin' },
  management: { kind: 'colleague', personId: 'p-2', teamId: 't-2', role: 'management' },
}
const ANON: Record<string, string> = {
  anon: 'anon-1',
  otherAnon: 'anon-2',
}
const sessions = {
  actorFor: async (token: string) => ACTORS[token] ?? null,
  anonymousUserId: async (token: string) => ANON[token] ?? null,
}

const PASS = { token: 'tok', expiresAt: '2026-11-28T15:42:17Z', sttUrl: 'wss://g/asr', ttsUrl: 'wss://g/tts', voiceId: 'v' }
const unavailable: Voice = { name: 'down', pass: async () => ({ ok: false, reason: 'unavailable' }) }

const appWith = (voice: Voice = fixedVoice(PASS), clock = fixedClock()) =>
  new Hono().route('/', voiceRoutes({ sessions, voice, clock, limits: { maxFailures: 3, windowMs: 10 * 60_000 } }))

async function ask(app: Hono, token: string | null) {
  const res = await app.request('/voice-token', { headers: token ? { authorization: `Bearer ${token}` } : {} })
  return { status: res.status, body: await res.json(), cache: res.headers.get('cache-control'), retryAfter: res.headers.get('retry-after') }
}

const get = (token: string | null, voice?: Voice) => ask(appWith(voice), token)

describe('GET /voice-token', () => {
  it('a signed-in guest gets a fresh pass, never cached', async () => {
    expect(await get('guest')).toEqual({ status: 200, body: PASS, cache: 'no-store', retryAfter: null })
  })

  it.each([
    ['no token', null, 401, 'invalid_session'],
    ['an unknown token', 'forged', 401, 'invalid_session'],
    ['a Property Management colleague', 'management', 403, 'forbidden'],
  ])('%s gets no pass', async (_, token, status, error) => {
    expect(await get(token)).toMatchObject({ status, body: { error } })
  })

  it('an admin gets a pass, to talk to a guest on a call', async () => {
    expect(await get('staff')).toEqual({ status: 200, body: PASS, cache: 'no-store', retryAfter: null })
  })

  it('an unregistered guest with an anonymous session gets a rate-limited pass for Can’t get in', async () => {
    const clock = fixedClock()
    const app = appWith(fixedVoice(PASS), clock)
    const statuses = [await ask(app, 'anon'), await ask(app, 'anon'), await ask(app, 'anon')].map((r) => r.status)
    const refused = await ask(app, 'anon')
    const other = await ask(app, 'otherAnon')
    expect({ statuses, refused: refused.status, other: other.status }).toEqual({ statuses: [200, 200, 200], refused: 429, other: 200 })
  })

  it('without a key the guest is told voice is off, so the app offers typing', async () => {
    expect(await get('guest', voiceOff)).toMatchObject({ status: 503, body: { error: 'voice_off' } })
  })

  it('when Gradium is down the guest is told it is unavailable', async () => {
    expect(await get('guest', unavailable)).toMatchObject({ status: 503, body: { error: 'voice_unavailable' } })
  })

  it('one booking gets only so many passes, also when signed in again; others are not held up; later it may again', async () => {
    const clock = fixedClock()
    const app = appWith(fixedVoice(PASS), clock)
    const statuses = [await ask(app, 'guest'), await ask(app, 'guestAgain'), await ask(app, 'guest')].map((r) => r.status)
    const refused = await ask(app, 'guestAgain')
    const other = await ask(app, 'otherGuest')
    clock.advance(10 * 60_000 + 1)
    const later = await ask(app, 'guest')
    expect({ statuses, refused: [refused.status, refused.body, refused.retryAfter], other: other.status, later: later.status }).toEqual({
      statuses: [200, 200, 200],
      refused: [429, { error: 'too_many' }, '600'],
      other: 200,
      later: 200,
    })
  })
})
