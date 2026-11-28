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

describe('PUT /playbook/voice', () => {
  const newest = async () => (await db.from('agent_voices').select('id, body, written_by_id').order('created_at', { ascending: false }).limit(1).single()).data!
  const put = (token: string | null, body: unknown) =>
    app.request('/playbook/voice', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    })

  // agent_voices is append-only, even for the server: tests compare only against the newest version,
  // and afterwards save the voice they found back as the newest, so the local agent sounds as before.
  let original: { id: string; body: string; written_by_id: string | null }
  beforeAll(async () => {
    original = await newest()
  })
  afterAll(async () => {
    const latest = await newest()
    if (latest.id !== original.id) {
      await db.from('agent_voices').insert({ body: original.body, written_by_id: original.written_by_id, replaces_id: latest.id })
    }
  })

  it('Guest Communication saves a new version, and the agent follows it from its next decision', async () => {
    const before = await newest()
    const res = await put(tokens.aylin, { body: '  Test: be direct. Never apologise. No em dashes.  ', basedOn: before.id })
    const after = await newest()
    expect({ status: res.status, id: ((await res.json()) as { id: string }).id, body: after.body, newVersion: after.id !== before.id }).toEqual({
      status: 201,
      id: after.id,
      body: 'Test: be direct. Never apologise. No em dashes.',
      newVersion: true,
    })
  })

  it('a save over a version someone already replaced is refused, so their words are not lost', async () => {
    const base = (await newest()).id
    const first = await put(tokens.aylin, { body: 'Test: first colleague', basedOn: base })
    const second = await put(tokens.aylin, { body: 'Test: second colleague', basedOn: base })
    expect({ first: first.status, second: second.status, error: await second.json(), stored: (await newest()).body }).toEqual({
      first: 201,
      second: 409,
      error: { error: 'stale' },
      stored: 'Test: first colleague',
    })
  })

  it.each([
    ['Guest Experience', 'priya', { body: 'Test: no' }, 403, 'forbidden'],
    ['Property Management', 'jonas', { body: 'Test: no' }, 403, 'forbidden'],
    ['someone without a token', null, { body: 'Test: no' }, 401, 'invalid_session'],
    ['an empty voice', 'aylin', { body: '   ' }, 400, 'invalid'],
    ['a voice longer than the limit', 'aylin', { body: 'x'.repeat(4001) }, 400, 'invalid'],
    ['a request without a body text', 'aylin', {}, 400, 'invalid'],
  ])('%s cannot change the voice', async (_, who, input, status, error) => {
    const before = await newest()
    const res = await put(who ? tokens[who] : null, { ...input, basedOn: before.id })
    expect({ status: res.status, body: await res.json(), unchanged: (await newest()).id === before.id }).toEqual({ status, body: { error }, unchanged: true })
  })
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
