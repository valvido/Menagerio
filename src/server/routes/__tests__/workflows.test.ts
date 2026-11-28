import { createClient } from '@supabase/supabase-js'
import { Hono } from 'hono'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fixedClock } from '../../clock/index.ts'
import { createPg } from '../../postgres/index.ts'
import { createSessions } from '../../sessions/index.ts'
import { createServiceClient } from '../../supabase/index.ts'
import { createWorkflowBuilder, scriptedBuilderModel } from '../../workflow-builder/index.ts'
import { createWorkflows } from '../../workflows/index.ts'
import { workflowRoutes } from '../workflows.ts'

// Runs against the local Supabase with the demo accounts (npm run db:reset).
// Works on workflows of its own, removed afterwards.

try {
  process.loadEnvFile()
} catch {
  // No .env: use the real environment.
}

const PASSWORD = 'menagerio-demo' // local demo accounts only, see supabase/seed_app.sql

async function tokenOf(email: string) {
  const browser = createClient(process.env.VITE_SUPABASE_URL!, process.env.VITE_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await browser.auth.signInWithPassword({ email, password: PASSWORD })
  if (error || !data.session) throw new Error(`sign-in as ${email} failed: ${error?.message}`)
  return data.session.access_token
}

const pg = createPg()
const db = createServiceClient()
let app: Hono
const tokens: Record<string, string> = {}

const post = (path: string, token: string | null, body?: unknown) =>
  app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- response bodies of several shapes
const answer = async (res: Response) => ({ status: res.status, body: (await res.json()) as any })

beforeAll(async () => {
  app = new Hono().route(
    '/',
    workflowRoutes({
      sessions: createSessions({ db, clock: fixedClock('2026-11-28T10:00:00Z') }),
      workflows: createWorkflows({ pg }),
      builder: createWorkflowBuilder({ model: scriptedBuilderModel }),
    }),
  )
  tokens.aylin = await tokenOf('aylin.demir@arbio.example') // Guest Communication
  tokens.priya = await tokenOf('priya.menon@arbio.example') // Guest Experience
  tokens.jonas = await tokenOf('jonas.albrecht@arbio.example') // Property Management Berlin
})

afterAll(async () => {
  await db.from('workflows').delete().like('name', 'Test: %')
  await pg.end()
})

async function created(name = 'Test: locked out') {
  const res = await post('/workflows', tokens.aylin, { name })
  return ((await res.json()) as { id: string }).id
}

describe('the workflow routes', () => {
  it('build a workflow with the builder, save its edits and publish it', async () => {
    const id = await created()
    const proposal = await answer(await post(`/workflows/${id}/builder`, tokens.aylin, { message: 'When a guest is locked out, try a remote unlock, then the key box' }))
    const saved = await answer(await post(`/workflows/${id}/draft`, tokens.aylin, { edits: proposal.body.edits }))
    const published = await answer(await post(`/workflows/${id}/publish`, tokens.aylin, {}))
    expect({
      proposal: [proposal.status, proposal.body.kind],
      saved: [saved.status, saved.body.version.issues],
      published: [published.status, published.body.liveVersionId === saved.body.version.id],
    }).toEqual({ proposal: [200, 'edits'], saved: [200, []], published: [200, true] })
  })

  it.each([
    ['an edit that would break the graph', { edits: [{ op: 'setStart', stepId: 'ghost' }] }, 422, 'edit_refused'],
    ['something that is not an edit', { edits: [{ op: 'paint' }] }, 400, 'invalid'],
  ])('refuse %s', async (_, body, status, error) => {
    const id = await created()
    const res = await answer(await post(`/workflows/${id}/draft`, tokens.aylin, body))
    expect({ status: res.status, error: res.body.error }).toEqual({ status, error })
  })

  it('refuse to publish an incomplete draft, and say what is missing', async () => {
    const id = await created()
    const res = await answer(await post(`/workflows/${id}/publish`, tokens.aylin, {}))
    expect({ status: res.status, error: res.body.error, codes: res.body.issues.map((i: { code: string }) => i.code) }).toEqual({
      status: 422,
      error: 'not_ready',
      codes: ['condition_missing', 'no_start'],
    })
  })

  it.each([
    ['Guest Experience', 'priya', 403, 'forbidden'],
    ['Property Management', 'jonas', 403, 'forbidden'],
    ['someone without a token', null, 401, 'invalid_session'],
  ])('let %s change nothing', async (_, who, status, error) => {
    const res = await answer(await post('/workflows', who ? tokens[who] : null, { name: 'Test: not mine' }))
    expect(res).toEqual({ status, body: { error } })
  })
})
