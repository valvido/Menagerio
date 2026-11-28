import { createClient } from '@supabase/supabase-js'
import type { APIRequestContext } from '@playwright/test'

// Drives the world player (POST /api/world/*) the way the demo does: as an
// admin. Things that happen to the system (a lock's report, a guest's message
// from a channel) reach casework only through it, never straight into a table.

try {
  process.loadEnvFile()
} catch {
  // No .env: use the real environment.
}

const PASSWORD = 'menagerio-demo' // local demo accounts only, see supabase/seed_app.sql
let token: Promise<string> | null = null

/** Aylin's access token (Guest Communication, admin). */
function adminToken(): Promise<string> {
  token ??= (async () => {
    const client = createClient(process.env.VITE_SUPABASE_URL!, process.env.VITE_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data, error } = await client.auth.signInWithPassword({ email: 'aylin.demir@arbio.example', password: PASSWORD })
    if (error || !data.session) throw new Error(`admin sign-in failed: ${error?.message}`)
    return data.session.access_token
  })()
  return token
}

async function post(request: APIRequestContext, path: string, body?: unknown) {
  const res = await request.post(`/api/world/${path}`, { headers: { authorization: `Bearer ${await adminToken()}` }, ...(body ? { data: body } : {}) })
  if (!res.ok()) throw new Error(`POST /api/world/${path}: ${res.status()} ${await res.text()}`)
  return res.json()
}

/** Fails at once when this situation's events were already handled: they are handled once, so the scenario needs a fresh database. */
async function requireFresh(situation: 'S01' | 'S02') {
  const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } })
  const { count, error } = await db.from('handled_events').select('id', { count: 'exact', head: true }).like('id', `world:${situation}-%`)
  if (error) throw new Error(`checking for a fresh database failed: ${error.message}`)
  if (count) throw new Error(`${situation} was already played into this database. Run npm run db:reset before the world scenarios.`)
}

export const world = {
  /** Fails unless the situation was never played into this database (run npm run db:reset before the world scenarios). */
  requireFresh,
  /** Nothing played, the locks as they were, the server's clock back at the snapshot. */
  reset: (request: APIRequestContext) => post(request, 'reset'),
  /** Plays a situation's rows up to `until` ('HH:MM' on Saturday 28 Nov, or an ISO time) and moves the server's clock there. */
  playUntil: (request: APIRequestContext, until: string, situation: 'S01' | 'S02') => post(request, 'play', { until, situation }),
}
