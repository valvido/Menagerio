import { Hono } from 'hono'
import type { Clock } from '../clock/index.ts'
import type { Insights } from '../insights/index.ts'
import type { Sessions } from '../sessions/index.ts'

/**
 * GET /insights/overview
 *   Authorization: Bearer <access token of an admin colleague>
 * 200 InsightsOverview (src/domain/insights) at the server's clock
 * 401 { error: 'invalid_session' }  no, a forged or an expired token
 * 403 { error: 'forbidden' }        not an admin (guests, Property Management)
 * 503 { error: 'unavailable' }      the event log could not be read
 */
export function insightsRoutes(deps: { sessions: Pick<Sessions, 'actorFor'>; insights: Insights; clock: Clock; onError?: (error: unknown) => void }) {
  const app = new Hono()

  app.get('/insights/overview', async (c) => {
    const token = c.req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1]
    const actor = token ? await deps.sessions.actorFor(token) : null
    if (!actor) return c.json({ error: 'invalid_session' }, 401)
    if (actor.kind !== 'colleague' || actor.role !== 'admin') return c.json({ error: 'forbidden' }, 403)
    try {
      return c.json(await deps.insights.overview(deps.clock.now()))
    } catch (error) {
      deps.onError?.(error)
      return c.json({ error: 'unavailable' }, 503)
    }
  })

  return app
}
