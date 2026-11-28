import { Hono, type Context } from 'hono'
import { z } from 'zod'
import type { Building } from '../building/index.ts'
import type { Clock } from '../clock/index.ts'
import { createAttemptLimiter, type Sessions } from '../sessions/index.ts'

/**
 * Building management (package 22).
 *
 * POST /building-emails/:id/send   { facts? } → { sentAt, to, subject, replyUrl }
 *   Property Management or an admin: Authorization: Bearer <access token>.
 *   replyUrl is null unless the fake outbox is in use (a demo plays the building management).
 *   400 invalid · 401 invalid_session · 403 forbidden · 404 not_found · 409 conflict (sent already) · 502 unavailable (not sent)
 *
 * GET  /building/reply/:token      → { form }      public, no login
 * POST /building/reply/:token      { status, backOn?, company?, name, note? } → { ok: true }
 *   404 unknown · 410 expired or answered (with { error }) · 400 invalid · 429 too_many_requests
 *   Every request to these two counts against the caller's address: at most
 *   PUBLIC_LIMITS.maxFailures in PUBLIC_LIMITS.windowMs.
 */
export const PUBLIC_LIMITS = { maxFailures: 30, windowMs: 10 * 60_000 }

export function buildingRoutes(deps: { sessions: Pick<Sessions, 'actorFor'>; building: Building; appUrl: string | null; limiterClock: Clock }) {
  const app = new Hono()
  const limiter = createAttemptLimiter(PUBLIC_LIMITS, deps.limiterClock)
  const emailId = z.uuid()
  const sendBody = z.strictObject({ facts: z.unknown().optional() })

  app.post('/building-emails/:id/send', async (c) => {
    const token = c.req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1]
    const actor = token ? await deps.sessions.actorFor(token) : null
    if (!actor) return c.json({ error: 'invalid_session' }, 401)
    if (actor.kind !== 'colleague' || (actor.role !== 'management' && actor.role !== 'admin')) return c.json({ error: 'forbidden' }, 403)
    if (!emailId.safeParse(c.req.param('id')).success) return c.json({ error: 'not_found', reason: 'no such email' }, 404)
    const body = sendBody.safeParse(await c.req.json().catch(() => ({})))
    if (!body.success) return c.json({ error: 'invalid', reason: 'expected { facts? }' }, 400)
    // The link points at the web app: APP_URL, else the app that asked (same origin in dev and on Vercel).
    const appUrl = deps.appUrl ?? c.req.header('origin') ?? new URL(c.req.url).origin
    const result = await deps.building.send(actor, c.req.param('id'), body.data.facts, appUrl)
    if (result.ok) return c.json({ sentAt: result.sentAt, to: result.to, subject: result.subject, replyUrl: result.replyUrl })
    const status = { not_found: 404, conflict: 409, invalid: 400, unavailable: 502 } as const
    return c.json({ error: result.code, reason: result.reason }, status[result.code])
  })

  /** Counts the request against the caller's address; a response when over the limit. */
  const limited = (c: Context) => {
    // The last hop is the one our proxy added; the first can be anything the client sent.
    const ip = c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim() || c.req.header('x-real-ip') || 'unknown'
    const waitMs = limiter.begin(`building-reply:${ip}`)
    if (!waitMs) return null
    c.header('retry-after', String(Math.ceil(waitMs / 1000)))
    return c.json({ error: 'too_many_requests' }, 429)
  }
  const closed = (c: Context, state: 'unknown' | 'expired' | 'answered') =>
    state === 'unknown' ? c.json({ error: 'not_found' }, 404) : c.json({ error: state }, 410)

  app.get('/building/reply/:token', async (c) => {
    const over = limited(c)
    if (over) return over
    const result = await deps.building.form(c.req.param('token'))
    return result.ok ? c.json({ form: result.form }) : closed(c, result.state)
  })

  app.post('/building/reply/:token', async (c) => {
    const over = limited(c)
    if (over) return over
    const result = await deps.building.answer(c.req.param('token'), await c.req.json().catch(() => undefined))
    if (result.ok) return c.json({ ok: true })
    if (result.state === 'invalid') return c.json({ error: 'invalid', issues: result.issues }, 400)
    return closed(c, result.state)
  })

  return app
}
