import { Hono } from 'hono'
import { z } from 'zod'
import type { Sessions } from '../sessions/index.ts'

const GuestBody = z.object({
  bookingCode: z.string().trim().min(1).max(64),
  lastName: z.string().trim().min(1).max(100),
})

/**
 * POST /session/guest
 *   Authorization: Bearer <access token of an anonymous Supabase session>
 *   { bookingCode, lastName }
 * 200 { reservationId }: refresh the session to get the guest claims.
 * 400 bad_request · 401 invalid_session · 404 not_found (wrong code or name,
 * never says which) · 429 too_many_attempts with Retry-After in seconds.
 */
export function sessionRoutes(sessions: Sessions) {
  const app = new Hono()

  app.post('/session/guest', async (c) => {
    const token = c.req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1]
    if (!token) return c.json({ error: 'invalid_session' }, 401)

    const body = GuestBody.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: 'bad_request' }, 400)

    const result = await sessions.signInGuest({ accessToken: token, ...body.data })
    if (result.ok) return c.json({ reservationId: result.reservationId })
    switch (result.reason) {
      case 'invalid_session':
        return c.json({ error: 'invalid_session' }, 401)
      case 'not_found':
        return c.json({ error: 'not_found' }, 404)
      case 'too_many_attempts':
        c.header('Retry-After', String(Math.ceil(result.retryAfterMs / 1000)))
        return c.json({ error: 'too_many_attempts' }, 429)
    }
  })

  return app
}
