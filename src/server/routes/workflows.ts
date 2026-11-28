import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { parseEdits, type Workflow } from '../../domain/workflows/index.ts'
import type { Sessions } from '../sessions/index.ts'
import type { WorkflowBuilder } from '../workflow-builder/index.ts'
import { editableOf, type Editor, type Refusal, type Workflows } from '../workflows/index.ts'

/**
 * Workflows in the Playbook, and the builder chat. Admin only:
 * Authorization: Bearer <access token>. Staff read workflows straight from
 * Supabase; these routes are the writes (only Guest Communication) plus reads
 * for scripts and tests.
 *
 * GET  /workflows                     → WorkflowView[]
 * GET  /workflows/:id                 → WorkflowView
 * POST /workflows                     { name, trigger? }   → 201 WorkflowView, with an empty draft v1
 * POST /workflows/:id/name            { name }             → WorkflowView
 * POST /workflows/:id/draft           { edits: Edit[] }    → { workflow, version }   applies the edits to the draft and saves it
 * POST /workflows/:id/publish         { note? }            → WorkflowView            the draft goes live
 * POST /workflows/:id/roll-back       { versionId }        → WorkflowView            an older published version goes live
 * POST /workflows/:id/approve | reject                     → { workflow: WorkflowView | null }   the version the agent drafted
 * POST /workflows/:id/builder         { message, history? } → BuilderAnswer         proposes edits to the draft, saves nothing
 *
 * 401 invalid_session · 403 forbidden · 404 not_found · 400 invalid (body)
 * 422 edit_refused { detail } · not_ready { issues } · invalid_name
 * 409 no_draft · not_waiting · not_published
 */
export function workflowRoutes(deps: { sessions: Pick<Sessions, 'actorFor'>; workflows: Workflows; builder: WorkflowBuilder }) {
  const { workflows, builder } = deps
  const app = new Hono()

  /** The admin asking, or the answer to send when it is not one. */
  async function editorOf(c: Context): Promise<Editor | Response> {
    const token = c.req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1]
    const actor = token ? await deps.sessions.actorFor(token) : null
    if (!actor) return c.json({ error: 'invalid_session' }, 401)
    if (actor.kind !== 'colleague' || actor.role !== 'admin') return c.json({ error: 'forbidden' }, 403)
    return { personId: actor.personId, teamId: actor.teamId }
  }

  async function bodyOf<T>(c: Context, schema: z.ZodType<T>): Promise<{ ok: true; value: T } | { ok: false; response: Response }> {
    let raw: unknown
    try {
      const text = await c.req.text()
      raw = text ? JSON.parse(text) : {}
    } catch {
      return { ok: false, response: c.json({ error: 'invalid', issues: ['the body is not JSON'] }, 400) }
    }
    const parsed = schema.safeParse(raw)
    if (!parsed.success) return { ok: false, response: c.json({ error: 'invalid', issues: parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`) }, 400) }
    return { ok: true, value: parsed.data }
  }

  function refused(c: Context, refusal: Refusal) {
    switch (refusal.reason) {
      case 'forbidden':
        return c.json({ error: 'forbidden' }, 403)
      case 'not_found':
        return c.json({ error: 'not_found' }, 404)
      case 'invalid_name':
        return c.json({ error: 'invalid_name' }, 422)
      case 'edit_refused':
        return c.json({ error: 'edit_refused', detail: refusal.detail }, 422)
      case 'not_ready':
        return c.json({ error: 'not_ready', issues: refusal.issues }, 422)
      case 'no_draft':
      case 'not_waiting':
      case 'not_published':
        return c.json({ error: refusal.reason }, 409)
    }
  }

  const trigger = z.strictObject({ event: z.string(), topic: z.string(), condition: z.string() }).partial()
  const createBody = z.strictObject({ name: z.string(), trigger: trigger.optional() })
  const nameBody = z.strictObject({ name: z.string() })
  const draftBody = z.strictObject({ edits: z.unknown() })
  const publishBody = z.strictObject({ note: z.string().max(500).optional() })
  const rollBackBody = z.strictObject({ versionId: z.string() })
  const builderBody = z.strictObject({
    message: z.string().trim().min(1).max(2000),
    history: z.array(z.strictObject({ from: z.enum(['admin', 'builder']), text: z.string().max(4000) })).max(40).default([]),
  })

  app.get('/workflows', async (c) => {
    const by = await editorOf(c)
    if (by instanceof Response) return by
    return c.json(await workflows.list())
  })

  app.get('/workflows/:id', async (c) => {
    const by = await editorOf(c)
    if (by instanceof Response) return by
    const workflow = await workflows.read(c.req.param('id'))
    return workflow ? c.json(workflow) : c.json({ error: 'not_found' }, 404)
  })

  app.post('/workflows', async (c) => {
    const by = await editorOf(c)
    if (by instanceof Response) return by
    const body = await bodyOf(c, createBody)
    if (!body.ok) return body.response
    const result = await workflows.create(by, body.value as { name: string; trigger?: Partial<Workflow['trigger']> })
    return result.ok ? c.json(result.workflow, 201) : refused(c, result)
  })

  app.post('/workflows/:id/name', async (c) => {
    const by = await editorOf(c)
    if (by instanceof Response) return by
    const body = await bodyOf(c, nameBody)
    if (!body.ok) return body.response
    const result = await workflows.rename(by, c.req.param('id'), body.value.name)
    return result.ok ? c.json(result.workflow) : refused(c, result)
  })

  app.post('/workflows/:id/draft', async (c) => {
    const by = await editorOf(c)
    if (by instanceof Response) return by
    const body = await bodyOf(c, draftBody)
    if (!body.ok) return body.response
    const edits = parseEdits(body.value.edits)
    if (!edits.ok) return c.json({ error: 'invalid', issues: edits.issues }, 400)
    const result = await workflows.edit(by, c.req.param('id'), edits.edits)
    return result.ok ? c.json({ workflow: result.workflow, version: result.version }) : refused(c, result)
  })

  app.post('/workflows/:id/publish', async (c) => {
    const by = await editorOf(c)
    if (by instanceof Response) return by
    const body = await bodyOf(c, publishBody)
    if (!body.ok) return body.response
    const result = await workflows.publish(by, c.req.param('id'), body.value.note)
    return result.ok ? c.json(result.workflow) : refused(c, result)
  })

  app.post('/workflows/:id/roll-back', async (c) => {
    const by = await editorOf(c)
    if (by instanceof Response) return by
    const body = await bodyOf(c, rollBackBody)
    if (!body.ok) return body.response
    const result = await workflows.rollBack(by, c.req.param('id'), body.value.versionId)
    return result.ok ? c.json(result.workflow) : refused(c, result)
  })

  app.post('/workflows/:id/:decision{approve|reject}', async (c) => {
    const by = await editorOf(c)
    if (by instanceof Response) return by
    const result = await workflows.decide(by, c.req.param('id'), c.req.param('decision') === 'approve' ? 'approve' : 'reject')
    return result.ok ? c.json({ workflow: result.workflow }) : refused(c, result)
  })

  app.post('/workflows/:id/builder', async (c) => {
    const by = await editorOf(c)
    if (by instanceof Response) return by
    const body = await bodyOf(c, builderBody)
    if (!body.ok) return body.response
    const workflow = await workflows.read(c.req.param('id'))
    if (!workflow) return c.json({ error: 'not_found' }, 404)
    const draft = editableOf(workflow)
    if (!draft) return c.json({ error: 'not_found' }, 404)
    return c.json(await builder.answer({ workflow: draft, message: body.value.message, history: body.value.history }))
  })

  return app
}

