import { Hono, type Context } from 'hono'
import { z } from 'zod'
import type { Actor, Refusal } from '../../domain/events/index.ts'
import type { Night } from '../night/index.ts'
import type { Sessions } from '../sessions/index.ts'

/**
 * The night phone. Admins only: Authorization: Bearer <access token>. The
 * night module decides who may (Guest Communication).
 *
 * GET  /night/calls/:id                → NightBrief   what the call screen shows
 * POST /night/cases/:id/key-box        → { sms }      the key box code in the chat and by SMS, the backup key job
 * POST /night/cases/:id/called         { personId } → {}   a call to a colleague, on the case and in the night log
 * GET  /night/handover                 → Handover     the current night's, as handed or as the agent's draft
 * POST /night/handover                 { toId, lines: [{ caseId, mark, line }] } → { id }
 * POST /night/handover/:id/confirm     { caseId } → {}   the day team owns the case
 *
 * 400 invalid · 401 invalid_session · 403 forbidden (not an admin)
 * 404 not_found · 403 not_allowed · 409 conflict, each with { error, reason }
 */
export function nightRoutes(deps: { sessions: Pick<Sessions, 'actorFor'>; night: Night }) {
  const { night } = deps
  const app = new Hono()
  const id = z.string().regex(/^[A-Za-z0-9]{6,40}$/)
  const caseId = z.string().regex(/^C-[0-9]+$/)
  const handOverBody = z.strictObject({
    toId: id,
    lines: z.array(z.strictObject({ caseId, mark: z.enum(['solved', 'contained', 'open']), line: z.string().trim().min(1).max(1000) }))
      .max(100)
      .refine((lines) => new Set(lines.map((l) => l.caseId)).size === lines.length, 'each case once'),
  })

  type Colleague = Extract<Actor, { kind: 'colleague' }>
  async function admin(c: Context): Promise<Colleague | Response> {
    const token = c.req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1]
    const actor = token ? await deps.sessions.actorFor(token) : null
    if (!actor) return c.json({ error: 'invalid_session' }, 401)
    if (actor.kind !== 'colleague' || actor.role !== 'admin') return c.json({ error: 'forbidden' }, 403)
    return actor
  }
  const refusal = (c: Context, r: Refusal) =>
    c.json({ error: r.code, reason: r.reason }, r.code === 'not_found' ? 404 : r.code === 'not_allowed' ? 403 : 409)
  const body = async <T>(c: Context, schema: z.ZodType<T>) => schema.safeParse(await c.req.json().catch(() => undefined))
  const notFound = (c: Context) => c.json({ error: 'not_found', reason: 'no such case or call' }, 404)

  app.get('/night/calls/:id', async (c) => {
    const by = await admin(c)
    if (by instanceof Response) return by
    if (!z.uuid().safeParse(c.req.param('id')).success) return notFound(c)
    const brief = await night.brief(c.req.param('id'))
    return brief ? c.json(brief) : notFound(c)
  })

  app.post('/night/cases/:id/key-box', async (c) => {
    const by = await admin(c)
    if (by instanceof Response) return by
    if (!caseId.safeParse(c.req.param('id')).success) return notFound(c)
    const result = await night.sendKeyBox(by, c.req.param('id'))
    return result.ok ? c.json({ sms: result.sms }) : refusal(c, result.refusal)
  })

  app.post('/night/cases/:id/called', async (c) => {
    const by = await admin(c)
    if (by instanceof Response) return by
    if (!caseId.safeParse(c.req.param('id')).success) return notFound(c)
    const parsed = await body(c, z.strictObject({ personId: id }))
    if (!parsed.success) return c.json({ error: 'invalid', issues: parsed.error.issues }, 400)
    const result = await night.called(by, c.req.param('id'), parsed.data.personId)
    return result.ok ? c.json({}) : refusal(c, result.refusal)
  })

  app.get('/night/handover', async (c) => {
    const by = await admin(c)
    if (by instanceof Response) return by
    return c.json(await night.handover())
  })

  app.post('/night/handover', async (c) => {
    const by = await admin(c)
    if (by instanceof Response) return by
    const parsed = await body(c, handOverBody)
    if (!parsed.success) return c.json({ error: 'invalid', issues: parsed.error.issues }, 400)
    const result = await night.handOver(by, parsed.data)
    return result.ok ? c.json({ id: result.id }) : refusal(c, result.refusal)
  })

  app.post('/night/handover/:id/confirm', async (c) => {
    const by = await admin(c)
    if (by instanceof Response) return by
    if (!z.uuid().safeParse(c.req.param('id')).success) return notFound(c)
    const parsed = await body(c, z.strictObject({ caseId }))
    if (!parsed.success) return c.json({ error: 'invalid', issues: parsed.error.issues }, 400)
    const result = await night.confirm(by, c.req.param('id'), parsed.data.caseId)
    return result.ok ? c.json({}) : refusal(c, result.refusal)
  })

  return app
}
