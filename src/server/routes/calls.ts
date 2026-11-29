import { Hono, type Context } from 'hono'
import { z } from 'zod'
import type { Actor, Refusal } from '../../domain/events/index.ts'
import type { Calls } from '../calls/index.ts'
import type { Sessions } from '../sessions/index.ts'

/**
 * Live assist's calls. Admins only: Authorization: Bearer <access token>.
 * Casework decides who may talk to the guest (Guest Communication).
 *
 * POST /calls             { caseId } → { call }   Call guest: the colleague calls the case's guest, the call is theirs
 * GET  /calls/:id/assist   → Assist (src/server/calls): Say next, playbook steps, proposed jobs, looked up, tags
 * POST /calls/:id/answer   → { call }   the colleague takes the call and the guest's conversation
 * POST /calls/:id/say      { id, text, draftId? } → { call }   said on the call, in English; the guest gets it translated
 * POST /calls/:id/shorter  { text } → { text }
 * POST /calls/:id/end      { handBack } → { call }   the summary goes on the case
 * POST /calls/:id/mode     { mode: 'direct' | 'relayed' } → { call }   voice to voice, or through the agent's voice
 *
 * Also for the guest (her own session):
 * GET  /calls/mine         → { line: GuestLine | null }   her live call: the room to connect to, the mode, her colleague
 * GET  /calls/ice          → { iceServers }   how two browsers reach each other (STUN, TURN when set); guests and admins
 *
 * 400 invalid · 401 invalid_session · 403 forbidden (not an admin)
 * 404 not_found · 403 not_allowed · 409 conflict, each with { error, reason }
 */
/** How two browsers reach each other: a public STUN server, and a TURN relay when one is set (strict networks need it). */
export type IceServer = { urls: string | string[]; username?: string; credential?: string }
export const DEFAULT_ICE: IceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }]

export function callRoutes(deps: { sessions: Pick<Sessions, 'actorFor'>; calls: Calls; iceServers?: IceServer[] }) {
  const { calls } = deps
  const app = new Hono()
  const text = z.string().trim().min(1).max(2000)
  const sayBody = z.strictObject({ id: z.string().regex(/^[A-Za-z0-9._:-]{8,100}$/), text, draftId: z.uuid().optional() })
  const shorterBody = z.strictObject({ text })
  const endBody = z.strictObject({ handBack: z.boolean() })
  const dialBody = z.strictObject({ caseId: z.string().regex(/^[A-Za-z0-9-]{1,40}$/) })
  const callId = z.uuid()
  const modeBody = z.strictObject({ mode: z.enum(['direct', 'relayed']) })

  type Colleague = Extract<Actor, { kind: 'colleague' }>
  /** The admin asking, or the answer to send. */
  async function adminOnly(c: Context): Promise<Colleague | Response> {
    const token = c.req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1]
    const actor = token ? await deps.sessions.actorFor(token) : null
    if (!actor) return c.json({ error: 'invalid_session' }, 401)
    if (actor.kind !== 'colleague' || actor.role !== 'admin') return c.json({ error: 'forbidden' }, 403)
    return actor
  }
  /** The admin asking about the call in the path, or the answer to send. */
  async function admin(c: Context): Promise<Colleague | Response> {
    const actor = await adminOnly(c)
    if (actor instanceof Response) return actor
    if (!callId.safeParse(c.req.param('id')).success) return c.json({ error: 'not_found', reason: 'no such call' }, 404)
    return actor
  }
  const refusal = (c: Context, r: Refusal) =>
    c.json({ error: r.code, reason: r.reason }, r.code === 'not_found' ? 404 : r.code === 'not_allowed' ? 403 : 409)
  const body = async <T>(c: Context, schema: z.ZodType<T>) => schema.safeParse(await c.req.json().catch(() => undefined))

  // Before /calls/:id: a guest asks for her own line.
  app.get('/calls/mine', async (c) => {
    const token = c.req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1]
    const actor = token ? await deps.sessions.actorFor(token) : null
    if (!actor) return c.json({ error: 'invalid_session' }, 401)
    if (actor.kind !== 'guest') return c.json({ error: 'forbidden' }, 403)
    c.header('Cache-Control', 'no-store')
    return c.json({ line: await calls.lineFor(actor.reservationId) })
  })

  app.get('/calls/ice', async (c) => {
    const token = c.req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1]
    const actor = token ? await deps.sessions.actorFor(token) : null
    if (!actor) return c.json({ error: 'invalid_session' }, 401)
    if (actor.kind !== 'guest' && !(actor.kind === 'colleague' && actor.role === 'admin')) return c.json({ error: 'forbidden' }, 403)
    c.header('Cache-Control', 'no-store')
    return c.json({ iceServers: deps.iceServers ?? DEFAULT_ICE })
  })

  app.post('/calls', async (c) => {
    const by = await adminOnly(c)
    if (by instanceof Response) return by
    const parsed = await body(c, dialBody)
    if (!parsed.success) return c.json({ error: 'invalid', issues: parsed.error.issues }, 400)
    const result = await calls.dial(by, parsed.data.caseId)
    return result.ok ? c.json({ call: result.call }) : refusal(c, result.refusal)
  })

  app.get('/calls/:id/assist', async (c) => {
    const by = await admin(c)
    if (by instanceof Response) return by
    const assist = await calls.assist(c.req.param('id'))
    return assist ? c.json(assist) : c.json({ error: 'not_found', reason: 'no such call' }, 404)
  })

  app.post('/calls/:id/answer', async (c) => {
    const by = await admin(c)
    if (by instanceof Response) return by
    const result = await calls.answer(by, c.req.param('id'))
    return result.ok ? c.json({ call: result.call }) : refusal(c, result.refusal)
  })

  app.post('/calls/:id/say', async (c) => {
    const by = await admin(c)
    if (by instanceof Response) return by
    const parsed = await body(c, sayBody)
    if (!parsed.success) return c.json({ error: 'invalid', issues: parsed.error.issues }, 400)
    const result = await calls.say(by, c.req.param('id'), parsed.data)
    return result.ok ? c.json({ call: result.call }) : refusal(c, result.refusal)
  })

  app.post('/calls/:id/shorter', async (c) => {
    const by = await admin(c)
    if (by instanceof Response) return by
    const parsed = await body(c, shorterBody)
    if (!parsed.success) return c.json({ error: 'invalid', issues: parsed.error.issues }, 400)
    const result = await calls.shorter(by, c.req.param('id'), parsed.data.text)
    return result.ok ? c.json({ text: result.text }) : refusal(c, result.refusal)
  })

  app.post('/calls/:id/end', async (c) => {
    const by = await admin(c)
    if (by instanceof Response) return by
    const parsed = await body(c, endBody)
    if (!parsed.success) return c.json({ error: 'invalid', issues: parsed.error.issues }, 400)
    const result = await calls.end(by, c.req.param('id'), parsed.data)
    return result.ok ? c.json({ call: result.call }) : refusal(c, result.refusal)
  })

  app.post('/calls/:id/mode', async (c) => {
    const by = await admin(c)
    if (by instanceof Response) return by
    const parsed = await body(c, modeBody)
    if (!parsed.success) return c.json({ error: 'invalid', issues: parsed.error.issues }, 400)
    const result = await calls.setMode(by, c.req.param('id'), parsed.data.mode)
    return result.ok ? c.json({ call: result.call }) : refusal(c, result.refusal)
  })

  return app
}
