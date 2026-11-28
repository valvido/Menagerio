import { Hono } from 'hono'
import { z } from 'zod'
import type { Colleague, Playbook } from '../playbook/index.ts'
import type { Db } from '../supabase/index.ts'

const RuleId = z.uuid()
const text = (value: unknown) => (typeof value === 'string' && value ? value : null)

/** The colleague a verified access token stands for, from the claims the access token hook set. Null when it does not verify. */
async function colleagueFrom(db: Db, token: string): Promise<Colleague | null> {
  const { data, error } = await db.auth.getClaims(token)
  if (error || !data) return null
  const meta = (data.claims.app_metadata ?? {}) as Record<string, unknown>
  return { role: text(meta.role), personId: text(meta.person_id), teamId: text(meta.team_id) }
}

/**
 * POST /rules/:id/approve · POST /rules/:id/reject
 *   Authorization: Bearer <access token of a signed-in colleague>
 * 200 { id, status }: approve makes the rule active, reject puts it back to draft.
 * 401 invalid_session · 403 forbidden (only Guest Communication decides learned
 * rules) · 404 not_found · 409 not_waiting (not waiting for approval, e.g.
 * someone decided first).
 */
export function playbookRoutes(deps: { db: Db; playbook: Playbook }) {
  const app = new Hono()

  app.post('/rules/:id/:decision{approve|reject}', async (c) => {
    const token = c.req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1]
    const colleague = token ? await colleagueFrom(deps.db, token) : null
    if (!colleague) return c.json({ error: 'invalid_session' }, 401)

    const id = RuleId.safeParse(c.req.param('id'))
    if (!id.success) return c.json({ error: 'not_found' }, 404)

    const decision = c.req.param('decision') === 'approve' ? 'approve' : 'reject'
    const result = await deps.playbook.decide(colleague, id.data, decision)
    if (result.ok) return c.json(result.rule)
    switch (result.reason) {
      case 'forbidden':
        return c.json({ error: 'forbidden' }, 403)
      case 'not_found':
        return c.json({ error: 'not_found' }, 404)
      case 'not_waiting':
        return c.json({ error: 'not_waiting' }, 409)
    }
  })

  return app
}
