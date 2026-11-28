import { Hono } from 'hono'
import { parseEvent } from '../../domain/events/index.ts'
import type { Casework } from '../casework/index.ts'
import type { Clock } from '../clock/index.ts'
import type { Sessions } from '../sessions/index.ts'

/**
 * POST /events
 *   Authorization: Bearer <Supabase access token of a guest or a colleague>
 *   body: one event without time and sender, e.g.
 *     { id, type: 'guest.said', reservationId, text, channel: 'chat' }
 *   The sender comes from the token; the time from the server's clock.
 *
 * 200 CaseOutcome (src/domain/events). Check `refused` for events casework
 *     turned down (nothing changed then), and `repeated` for a retried id.
 * 400 { error: 'invalid', issues }    the body is not a well-formed event
 * 401 { error: 'invalid_session' }    no, a forged or an expired token, or no role yet
 * 403 { error: 'forbidden', issues }  this sender may not send this event type
 */
export function eventRoutes(deps: { sessions: Pick<Sessions, 'actorFor'>; casework: Casework; clock: Clock }) {
  const app = new Hono()

  app.post('/events', async (c) => {
    const token = c.req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1]
    const actor = token ? await deps.sessions.actorFor(token) : null
    if (!actor) return c.json({ error: 'invalid_session' }, 401)

    const body = await c.req.json().catch(() => undefined)
    const parsed = parseEvent(body, actor, deps.clock.now().toISOString())
    if (!parsed.ok) return c.json({ error: parsed.reason, issues: parsed.issues }, parsed.reason === 'invalid' ? 400 : 403)

    return c.json(await deps.casework.handle(parsed.event))
  })

  return app
}
