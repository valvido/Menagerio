import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import type { Actor } from '../../../domain/events'
import { fixedVoice, voiceOff, type Voice } from '../../voice/index.ts'
import { voiceRoutes } from '../voice.ts'

// Sessions are given as a table of known tokens: who signs in is the sessions
// module's job (tested there); this route only decides who may have a pass.
const ACTORS: Record<string, Actor> = {
  guest: { kind: 'guest', reservationId: 'rsv-1' },
  staff: { kind: 'colleague', personId: 'p-1', teamId: 't-1', role: 'admin' },
}
const sessions = { actorFor: async (token: string) => ACTORS[token] ?? null }

const PASS = { token: 'tok', expiresAt: '2026-11-28T15:42:17Z', sttUrl: 'wss://g/asr', ttsUrl: 'wss://g/tts', voiceId: 'v' }
const unavailable: Voice = { name: 'down', pass: async () => ({ ok: false, reason: 'unavailable' }) }

async function get(token: string | null, voice: Voice = fixedVoice(PASS)) {
  const app = new Hono().route('/', voiceRoutes({ sessions, voice }))
  const res = await app.request('/voice-token', { headers: token ? { authorization: `Bearer ${token}` } : {} })
  return { status: res.status, body: await res.json(), cache: res.headers.get('cache-control') }
}

describe('GET /voice-token', () => {
  it('a signed-in guest gets a fresh pass, never cached', async () => {
    expect(await get('guest')).toEqual({ status: 200, body: PASS, cache: 'no-store' })
  })

  it.each([
    ['no token', null, 401, 'invalid_session'],
    ['an unknown token', 'forged', 401, 'invalid_session'],
    ['a colleague', 'staff', 403, 'forbidden'],
  ])('%s gets no pass', async (_, token, status, error) => {
    expect(await get(token)).toMatchObject({ status, body: { error } })
  })

  it('without a key the guest is told voice is off, so the app offers typing', async () => {
    expect(await get('guest', voiceOff)).toMatchObject({ status: 503, body: { error: 'voice_off' } })
  })

  it('when Gradium is down the guest is told it is unavailable', async () => {
    expect(await get('guest', unavailable)).toMatchObject({ status: 503, body: { error: 'voice_unavailable' } })
  })
})
