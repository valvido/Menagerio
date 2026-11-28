import { createClient } from '@supabase/supabase-js'
import { Hono } from 'hono'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createPlaybook } from '../../playbook/index.ts'
import { createServiceClient, type Db } from '../../supabase/index.ts'
import { playbookRoutes } from '../playbook.ts'

// Runs against the local Supabase with Arbio's data and the demo accounts
// loaded (npm run db:reset). Works on a rule of its own, removed afterwards.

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

let db: Db
let app: Hono
let ruleId: string
const tokens: Record<string, string> = {}

const post = (path: string, token: string | null) =>
  app.request(path, { method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {} })

const statusOfRule = async () => (await db.from('rules').select('status').eq('id', ruleId).single()).data?.status

beforeAll(async () => {
  db = createServiceClient()
  app = new Hono().route('/', playbookRoutes({ db, playbook: createPlaybook({ db }) }))
  tokens.aylin = await tokenOf('aylin.demir@arbio.example') // Guest Communication
  tokens.priya = await tokenOf('priya.menon@arbio.example') // Guest Experience
  tokens.jonas = await tokenOf('jonas.albrecht@arbio.example') // Property Management Berlin
})

beforeEach(async () => {
  const { data, error } = await db
    .from('rules')
    .insert({
      category: 'cleaning',
      title: 'Test: remove the departure cleaning when a stay is extended by hand',
      applies_when: 'A guest extends their stay by hand.',
      agent_does: '1. Remove the departure cleaning of the old reservation.',
      status: 'waiting_for_approval',
      source: 'learned',
    })
    .select('id')
    .single()
  if (error) throw new Error(error.message)
  ruleId = data.id
})

afterAll(async () => {
  await db.from('rules').delete().like('title', 'Test: %')
})

describe('POST /rules/:id/approve and /reject', () => {
  it('Guest Communication approves a learned rule, and the agent follows it from now on', async () => {
    const res = await post(`/rules/${ruleId}/approve`, tokens.aylin)
    expect({ status: res.status, body: await res.json(), stored: await statusOfRule() }).toEqual({
      status: 200,
      body: { id: ruleId, status: 'active' },
      stored: 'active',
    })
  })

  it('Guest Communication rejects a learned rule, and it goes back to draft', async () => {
    const res = await post(`/rules/${ruleId}/reject`, tokens.aylin)
    expect({ status: res.status, body: await res.json(), stored: await statusOfRule() }).toEqual({
      status: 200,
      body: { id: ruleId, status: 'draft' },
      stored: 'draft',
    })
  })

  it.each([
    ['Guest Experience', 'priya', 403, 'forbidden'],
    ['Property Management', 'jonas', 403, 'forbidden'],
    ['someone without a token', null, 401, 'invalid_session'],
    ['a forged token', 'forged', 401, 'invalid_session'],
  ])('%s cannot decide a learned rule', async (_, who, status, error) => {
    const token = who === null ? null : who === 'forged' ? `${tokens.aylin.slice(0, -4)}AAAA` : tokens[who]
    const res = await post(`/rules/${ruleId}/approve`, token)
    expect({ status: res.status, body: await res.json(), stored: await statusOfRule() }).toEqual({
      status,
      body: { error },
      stored: 'waiting_for_approval',
    })
  })

  it('a second decision on the same rule is refused, and the first one stands', async () => {
    await post(`/rules/${ruleId}/approve`, tokens.aylin)
    const res = await post(`/rules/${ruleId}/reject`, tokens.aylin)
    expect({ status: res.status, body: await res.json(), stored: await statusOfRule() }).toEqual({
      status: 409,
      body: { error: 'not_waiting' },
      stored: 'active',
    })
  })

  it.each([
    ['an unknown rule', '00000000-0000-4000-8000-000000000000'],
    ['an id that is not a rule id', 'not-a-rule'],
  ])('%s is not found', async (_, id) => {
    const res = await post(`/rules/${id}/approve`, tokens.aylin)
    expect({ status: res.status, body: await res.json() }).toEqual({ status: 404, body: { error: 'not_found' } })
  })
})
