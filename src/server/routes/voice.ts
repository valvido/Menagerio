import { Hono } from 'hono'
import type { Clock } from '../clock/index.ts'
import { createAttemptLimiter, type AttemptLimits, type Sessions } from '../sessions/index.ts'
import type { Voice } from '../voice/index.ts'

/**
 * Passes per reservation: every pass opens one Gradium socket on our key. A
 * voice turn takes two (listen, speak), so 60 in 10 minutes is a long, lively call.
 * Counted in memory, per server process: on Vercel each warm instance counts on its own.
 */
export const VOICE_PASS_LIMITS: AttemptLimits = { maxFailures: 60, windowMs: 10 * 60_000 }

/** Unregistered guests in "Can't get in?" get a tighter pass cap per anonymous session. */
export const HELP_VOICE_PASS_LIMITS: AttemptLimits = { maxFailures: 20, windowMs: 10 * 60_000 }

/**
 * GET /voice-token
 *   Authorization: Bearer <access token of a signed-in guest, an admin on a call, or an anonymous help session>
 * 200 VoicePass (src/server/voice): { token, expiresAt, sttUrl, ttsUrl, voiceId }.
 *     Single-use: one per WebSocket. The browser opens `${sttUrl}?token=…` or `${ttsUrl}?token=…`.
 * 401 invalid_session: no token, or a forged or expired one.
 * 403 forbidden: signed in, but neither a guest nor an admin.
 * 429 too_many: this reservation, colleague or anonymous session asked for too many passes lately; Retry-After in seconds.
 * 503 voice_off: voice is not set up here (no key); the guest types instead.
 * 503 voice_unavailable: Gradium could not be reached; try again or type.
 */
export function voiceRoutes(deps: {
  sessions: Pick<Sessions, 'actorFor'> & Partial<Pick<Sessions, 'anonymousUserId'>>
  voice: Voice
  clock: Clock
  limits?: AttemptLimits
  helpLimits?: AttemptLimits
}) {
  const app = new Hono()
  const passes = createAttemptLimiter(deps.limits ?? VOICE_PASS_LIMITS, deps.clock)
  const helpPasses = createAttemptLimiter(deps.helpLimits ?? deps.limits ?? HELP_VOICE_PASS_LIMITS, deps.clock)

  app.get('/voice-token', async (c) => {
    const token = c.req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1]
    if (!token) return c.json({ error: 'invalid_session' }, 401)

    const actor = await deps.sessions.actorFor(token)
    let who: string
    let limiter = passes

    if (actor) {
      // Guests talk to the agent; admins talk to a guest on a call (Live assist, package 15).
      const id = actor.kind === 'guest' ? actor.reservationId : actor.kind === 'colleague' && actor.role === 'admin' ? `person:${actor.personId}` : null
      if (!id) return c.json({ error: 'forbidden' }, 403)
      who = id
    } else {
      // Unregistered guests in "Can't get in?" talk over an anonymous Supabase session.
      const anonId = await deps.sessions.anonymousUserId?.(token)
      if (!anonId) return c.json({ error: 'invalid_session' }, 401)
      who = `anon:${anonId}`
      limiter = helpPasses
    }

    c.header('Cache-Control', 'no-store')
    // Counted per reservation, colleague or anonymous user, not per session: signing in again does not start afresh.
    const waitMs = limiter.begin(who)
    if (waitMs > 0) {
      c.header('Retry-After', String(Math.ceil(waitMs / 1000)))
      return c.json({ error: 'too_many' }, 429)
    }

    const result = await deps.voice.pass()
    if (!result.ok) return c.json({ error: result.reason === 'off' ? 'voice_off' : 'voice_unavailable' }, 503)
    return c.json(result.pass)
  })

  return app
}
