import { Hono } from 'hono'
import type { AgentToolInfo } from '../../domain/agents/index.ts'
import type { Sessions } from '../sessions/index.ts'

/**
 * GET /agents/tools
 *   Authorization: Bearer <access token of an admin colleague>
 * 200 { tools: AgentToolInfo[] }  the agent's tools, for Agent control to switch
 * 401 { error: 'invalid_session' }
 * 403 { error: 'forbidden' }      not an admin
 *
 * Only the list: the settings are rows admins read themselves (agent_tools),
 * and changing them is an event (tool.set, POST /api/events).
 */
export function agentRoutes(deps: { sessions: Pick<Sessions, 'actorFor'>; tools: AgentToolInfo[] }) {
  const app = new Hono()

  app.get('/agents/tools', async (c) => {
    const token = c.req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1]
    const actor = token ? await deps.sessions.actorFor(token) : null
    if (!actor) return c.json({ error: 'invalid_session' }, 401)
    if (actor.kind !== 'colleague' || actor.role !== 'admin') return c.json({ error: 'forbidden' }, 403)
    return c.json({ tools: deps.tools })
  })

  return app
}
