import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { fixedClock, systemClock } from './clock/index.ts'
import { sessionRoutes } from './routes/session.ts'
import { createSessions } from './sessions/index.ts'
import { createServiceClient } from './supabase/index.ts'

// Composition root: builds adapters, wires modules, maps routes to them.

try {
  process.loadEnvFile() // reads .env when present
} catch {
  // No .env file: use the real environment.
}

// CLOCK_FIXED_AT (an ISO time) freezes the server's clock, e.g. at the snapshot for a demo.
const clock = process.env.CLOCK_FIXED_AT ? fixedClock(process.env.CLOCK_FIXED_AT) : systemClock
const db = createServiceClient()
const sessions = createSessions({ db, clock })

const app = new Hono().basePath('/api')

app.get('/health', (c) => c.json({ ok: true }))
app.route('/', sessionRoutes(sessions))

const port = Number(process.env.PORT ?? 8787)

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`server listening on http://localhost:${info.port}`)
})
