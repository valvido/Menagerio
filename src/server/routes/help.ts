import { Hono } from 'hono'
import { z } from 'zod'
import type { Helpdesk } from '../helpdesk/index.ts'

const optional = (max: number) =>
  z.string().trim().max(max).optional().transform((v) => v || undefined)

const HelpBody = z.object({
  requestId: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
  problem: z.string().trim().min(1).max(2000),
  lastName: optional(100),
  bookingCode: optional(64),
  contact: optional(200),
})

/**
 * POST /help   the "Can't get in?" chat on the sign-in page
 *   Authorization: Bearer <access token of an anonymous Supabase session>
 *   { requestId, problem, lastName?, bookingCode?, contact? }
 * 200 { status: 'signed_in', reservationId }: refresh the session, then open the chat.
 * 200 { status: 'handed_to_person', caseId }: a colleague reaches them at their contact.
 * 400 bad_request (also: no code and name to check, and no valid phone or email) · 401 invalid_session · 404 not_found (wrong code or name,
 * never says which) · 409 refused · 429 too_many_attempts with Retry-After in seconds.
 */
export function helpRoutes(helpdesk: Helpdesk) {
  const app = new Hono()

  app.post('/help', async (c) => {
    const token = c.req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1]
    if (!token) return c.json({ error: 'invalid_session' }, 401)

    const body = HelpBody.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: 'bad_request' }, 400)

    const result = await helpdesk.ask({ accessToken: token, ...body.data })
    if (result.ok) {
      return result.status === 'signed_in'
        ? c.json({ status: result.status, reservationId: result.reservationId })
        : c.json({ status: result.status, caseId: result.caseId })
    }
    switch (result.reason) {
      case 'invalid_session':
        return c.json({ error: 'invalid_session' }, 401)
      case 'not_found':
        return c.json({ error: 'not_found' }, 404)
      case 'refused':
        return c.json({ error: 'refused' }, 409)
      case 'incomplete':
        return c.json({ error: 'bad_request' }, 400)
      case 'too_many_attempts':
        c.header('Retry-After', String(Math.ceil(result.retryAfterMs / 1000)))
        return c.json({ error: 'too_many_attempts' }, 429)
    }
  })

  return app
}
