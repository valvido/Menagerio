import { createClient } from '@supabase/supabase-js'
import { Hono } from 'hono'
import { afterAll, beforeAll, expect, it } from 'vitest'
import type { Workflow } from '../../../domain/workflows/index.ts'
import { createPg } from '../../postgres/index.ts'
import { createServiceClient } from '../../supabase/index.ts'
import type { Scenario, TryResult } from '../../workflow-try/index.ts'
import { workflowTryRoutes } from '../workflow-try.ts'

// Who may try a workflow and what the route reads. The scenario itself is
// faked here; src/server/workflow-try has its own tests. Runs against the
// local Supabase with the demo accounts (npm run db:reset).

try {
  process.loadEnvFile()
} catch {
  // No .env: use the real environment.
}

const PASSWORD = 'menagerio-demo' // local demo accounts only, see supabase/seed_app.sql
const LOCKOUT_V1 = '8a0c1f3e-5b1d-4c2a-9f00-000000000101'

async function tokenOf(email: string) {
  const browser = createClient(process.env.VITE_SUPABASE_URL!, process.env.VITE_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data, error } = await browser.auth.signInWithPassword({ email, password: PASSWORD })
  if (error || !data.session) throw new Error(`sign-in as ${email} failed: ${error?.message}`)
  return data.session.access_token
}

const pg = createPg()
afterAll(() => pg.end())
const tried: { scenario: Scenario; workflow: Workflow }[] = []
const app = new Hono().route(
  '/',
  workflowTryRoutes({
    db: createServiceClient(),
    pg,
    tryWorkflow: async (input) => {
      if (input.workflow.trigger.topic === 'boom') throw new Error('the database failed')
      tried.push(input)
      return { scenario: input.scenario, followed: true, status: 'resolved', path: [], waitingOn: null, guestSaw: [], caseStatus: 'resolved', issues: [] } satisfies TryResult
    },
  }),
)
const tokens: Record<string, string> = {}
beforeAll(async () => {
  tokens.aylin = await tokenOf('aylin.demir@arbio.example') // admin, Guest Communication
  tokens.jonas = await tokenOf('jonas.albrecht@arbio.example') // management
})

const post = (body: unknown, token: string | null) =>
  app.request('/workflow-try', { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) })

it('only a signed-in admin may try a workflow', async () => {
  expect((await post({ scenario: 'S02', versionId: LOCKOUT_V1 }, null)).status).toBe(401)
  expect((await post({ scenario: 'S02', versionId: LOCKOUT_V1 }, tokens.jonas)).status).toBe(403)
})

it('tries a stored version on the scenario', async () => {
  const response = await post({ scenario: 'S02', versionId: LOCKOUT_V1 }, tokens.aylin)
  expect(response.status).toBe(200)
  expect(tried.at(-1)).toMatchObject({ scenario: 'S02', workflow: { start: 'unlock', trigger: { topic: 'access' } } })
})

it('tries a workflow sent as the canvas holds it; refuses one that does not read, or an unknown scenario or version', async () => {
  const workflow = tried.at(-1)!.workflow
  expect((await post({ scenario: 'S02_lock_answers', workflow }, tokens.aylin)).status).toBe(200)
  expect((await post({ scenario: 'S02', workflow: { ...workflow, level: 'reckless' } }, tokens.aylin)).status).toBe(400)
  expect((await post({ scenario: 'S09', versionId: LOCKOUT_V1 }, tokens.aylin)).status).toBe(400)
  expect((await post({ scenario: 'S02', versionId: '00000000-0000-4000-8000-000000000000' }, tokens.aylin)).status).toBe(404)
})

it('a scenario that fails to play answers a clear error, not a crash', async () => {
  const workflow = tried.at(-1)!.workflow
  const response = await post({ scenario: 'S02', workflow: { ...workflow, trigger: { ...workflow.trigger, topic: 'boom' } } }, tokens.aylin)
  expect({ status: response.status, body: await response.json() }).toEqual({ status: 500, body: { error: 'try_failed', reason: expect.any(String) } })
})
