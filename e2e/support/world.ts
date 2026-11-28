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

export const world = {
  /** A clean day: Menagerio's data and the locks as seeded, nothing played, the server's clock back at the snapshot. */
  reset: (request: APIRequestContext) => post(request, 'reset'),
  /** Plays a situation's rows up to `until` ('HH:MM' on Saturday 28 Nov, or an ISO time) and moves the server's clock there. */
  playUntil: (request: APIRequestContext, until: string, situation: 'S01' | 'S02') => post(request, 'play', { until, situation }),
}
