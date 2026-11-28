import { Hono } from 'hono'
import { z } from 'zod'
import { fromVersionColumns, type VersionColumns, type Workflow } from '../../domain/workflows/index.ts'
import type { Pg } from '../postgres/index.ts'
import type { Db } from '../supabase/index.ts'
import { SCENARIOS, type Scenario, type TryResult } from '../workflow-try/index.ts'

const text = (value: unknown) => (typeof value === 'string' && value ? value : null)

/** The role in a verified access token's claims; null when it does not verify. */
async function roleFrom(db: Db, token: string): Promise<string | null> {
  const { data, error } = await db.auth.getClaims(token)
  if (error || !data) return null
  return text(((data.claims.app_metadata ?? {}) as Record<string, unknown>).role) ?? ''
}

const body = z.union([
  z.object({ scenario: z.enum(SCENARIOS), versionId: z.uuid() }),
  z.object({
    scenario: z.enum(SCENARIOS),
    workflow: z.object({
      trigger: z.unknown(),
      level: z.unknown(),
      timeBudgetSeconds: z.unknown(),
      limits: z.unknown(),
      start: z.unknown(),
      steps: z.unknown(),
    }),
  }),
])

/**
 * POST /workflow-try
 *   Authorization: Bearer <access token of a signed-in admin>
 *   { scenario: 'S01' | 'S02' | 'S02_lock_answers', versionId }   a stored version (a draft or published)
 *   { scenario, workflow }                                        a workflow as the canvas holds it (not saved)
 * 200 TryResult: whether the scripted agent picked the workflow, the run's
 * status, the path of steps and outcomes, the step it still waits on, what the
 * guest read, and the workflow's validate issues (it is tried anyway).
 * Nothing it does is kept: the scenario runs in a rolled-back transaction.
 * 400 invalid (body, or a workflow that does not read) · 401 invalid_session
 * · 403 forbidden (not an admin) · 404 not_found (no such version)
 * · 500 try_failed (the scenario failed to play; nothing was kept).
 */
export function workflowTryRoutes(deps: { db: Db; pg: Pg; tryWorkflow: (input: { scenario: Scenario; workflow: Workflow }) => Promise<TryResult> }) {
  const app = new Hono()

  app.post('/workflow-try', async (c) => {
    const token = c.req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1]
    const role = token ? await roleFrom(deps.db, token) : null
    if (role === null) return c.json({ error: 'invalid_session' }, 401)
    if (role !== 'admin') return c.json({ error: 'forbidden' }, 403)

    const parsed = body.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: 'invalid' }, 400)

    let columns: VersionColumns
    if ('versionId' in parsed.data) {
      const id = parsed.data.versionId
      const [row] = await deps.pg.transaction((tx) => tx<VersionColumns[]>`
        select trigger, graph, level, time_budget_seconds, limits from workflow_versions where id = ${id}`)
      if (!row) return c.json({ error: 'not_found' }, 404)
      columns = row
    } else {
      const w = parsed.data.workflow
      columns = { trigger: w.trigger, graph: { start: w.start, steps: w.steps }, level: w.level, time_budget_seconds: w.timeBudgetSeconds, limits: w.limits } as VersionColumns
    }
    const workflow = fromVersionColumns(columns)
    if (!workflow.ok) return c.json({ error: 'invalid', issues: workflow.issues }, 400)
    try {
      return c.json(await deps.tryWorkflow({ scenario: parsed.data.scenario, workflow: workflow.value }))
    } catch (error) {
      console.error('workflow-try: the scenario failed', error)
      return c.json({ error: 'try_failed', reason: 'The scenario could not be played. Nothing was changed; try again.' }, 500)
    }
  })

  return app
}
