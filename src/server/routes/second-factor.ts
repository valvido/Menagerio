import { Hono, type Context } from 'hono'
import { z } from 'zod'
import type { SecondFactor } from '../second-factor/index.ts'

const VerifyBody = z.object({ code: z.string().trim().min(1).max(20) })

/**
 * The code a colleague types after their password (STAFF_2FA=on). Both take
 * the access token of the password session, whose claims say
 * second_factor: 'pending'.
 *
 * POST /session/second-factor/send
 * 200 { sentTo, expiresAt, devCode } (devCode only with the fake sender) ·
 * 401 invalid_session (bad token, or no code is due for it) · 422 no_phone ·
 * 429 too_many_sends with Retry-After in seconds · 502 send_failed.
 *
 * POST /session/second-factor/verify { code }
 * 200 { ok: true }: refresh the session to get the role. 400 bad_request ·
 * 401 invalid_session · 404 no_code · 410 expired · 422 wrong_code
 * { attemptsLeft } · 429 too_many_attempts (send a new code).
 *
 * POST /session/second-factor/demo
 * 200 { ok: true }: a seeded demo colleague skips the code; refresh the session.
 * 401 invalid_session · 403 not_demo (not a demo account, or DEMO_SIGN_IN=off).
 */
export function secondFactorRoutes(secondFactor: SecondFactor) {
  const app = new Hono()

  const pending = async (c: Context) => {
    const token = c.req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1]
    return token ? secondFactor.pendingFor(token) : null
  }

  app.post('/session/second-factor/send', async (c) => {
    const who = await pending(c)
    if (!who) return c.json({ error: 'invalid_session' }, 401)
    const result = await secondFactor.send(who)
    if (result.ok) return c.json({ sentTo: result.sentTo, expiresAt: result.expiresAt.toISOString(), devCode: result.devCode })
    switch (result.reason) {
      case 'not_needed':
        return c.json({ error: 'invalid_session' }, 401)
      case 'no_phone':
        return c.json({ error: 'no_phone' }, 422)
      case 'too_many_sends':
        c.header('Retry-After', String(Math.ceil(result.retryAfterMs / 1000)))
        return c.json({ error: 'too_many_sends' }, 429)
      case 'send_failed':
        return c.json({ error: 'send_failed' }, 502)
    }
  })

  app.post('/session/second-factor/verify', async (c) => {
    const who = await pending(c)
    if (!who) return c.json({ error: 'invalid_session' }, 401)
    const body = VerifyBody.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: 'bad_request' }, 400)
    const result = await secondFactor.verify({ ...who, code: body.data.code })
    if (result.ok) return c.json({ ok: true })
    switch (result.reason) {
      case 'no_code':
        return c.json({ error: 'no_code' }, 404)
      case 'expired':
        return c.json({ error: 'expired' }, 410)
      case 'wrong_code':
        return c.json({ error: 'wrong_code', attemptsLeft: result.attemptsLeft }, 422)
      case 'too_many_attempts':
        return c.json({ error: 'too_many_attempts' }, 429)
    }
  })

  app.post('/session/second-factor/demo', async (c) => {
    const who = await pending(c)
    if (!who) return c.json({ error: 'invalid_session' }, 401)
    const result = await secondFactor.skipForDemo(who)
    if (result.ok) return c.json({ ok: true })
    return result.reason === 'not_needed' ? c.json({ error: 'invalid_session' }, 401) : c.json({ error: 'not_demo' }, 403)
  })

  return app
}
