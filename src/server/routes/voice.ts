import { Hono } from 'hono'
import type { Sessions } from '../sessions/index.ts'
import type { Voice } from '../voice/index.ts'

/**
 * GET /voice-token
 *   Authorization: Bearer <access token of a signed-in guest>
 * 200 VoicePass (src/server/voice): { token, expiresAt, sttUrl, ttsUrl, voiceId }.
 *     Single-use: one per WebSocket. The browser opens `${sttUrl}?token=…` or `${ttsUrl}?token=…`.
 * 401 invalid_session: no token, or a forged or expired one.
 * 403 forbidden: signed in, but not as a guest.
 * 503 voice_off: voice is not set up here (no key); the guest types instead.
 * 503 voice_unavailable: Gradium could not be reached; try again or type.
 */
export function voiceRoutes(deps: { sessions: Pick<Sessions, 'actorFor'>; voice: Voice }) {
  const app = new Hono()

  app.get('/voice-token', async (c) => {
    const token = c.req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1]
    const actor = token ? await deps.sessions.actorFor(token) : null
    if (!actor) return c.json({ error: 'invalid_session' }, 401)
    if (actor.kind !== 'guest') return c.json({ error: 'forbidden' }, 403)

    const result = await deps.voice.pass()
    c.header('Cache-Control', 'no-store')
    if (!result.ok) return c.json({ error: result.reason === 'off' ? 'voice_off' : 'voice_unavailable' }, 503)
    return c.json(result.pass)
  })

  return app
}
