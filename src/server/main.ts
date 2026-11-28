import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { createAgentModel } from './agent/index.ts'
import { createCasework } from './casework/index.ts'
import { fixedClock, systemClock } from './clock/index.ts'
import { doorTools } from './doors/index.ts'
import { databaseLockStore, simulatedLocks } from './locks/index.ts'
import { createPg } from './postgres/index.ts'
import { eventRoutes } from './routes/events.ts'
import { createPlaybook } from './playbook/index.ts'
import { playbookRoutes } from './routes/playbook.ts'
import { sessionRoutes } from './routes/session.ts'
import { stayRoutes } from './routes/stay.ts'
import { worldRoutes } from './routes/world.ts'
import { createSessions } from './sessions/index.ts'
import { createStay } from './stay/index.ts'
import { createServiceClient } from './supabase/index.ts'
import { createTimers } from './timers/index.ts'
import { createWorld, databaseFacts } from './world/index.ts'

// Composition root: builds adapters, wires modules, maps routes to them.

try {
  process.loadEnvFile() // reads .env when present
} catch {
  // No .env file: use the real environment.
}

// CLOCK_FIXED_AT (an ISO time) freezes the server's clock, e.g. at the snapshot for a demo.
const clock = process.env.CLOCK_FIXED_AT ? fixedClock(process.env.CLOCK_FIXED_AT) : systemClock
const db = createServiceClient()
const pg = createPg()
const sessions = createSessions({ db, clock })
const model = createAgentModel()
console.log(`agent: ${model.name}`)
// Locks: simulated over smart_locks until a real vendor's adapter replaces it.
const locks = simulatedLocks({ store: databaseLockStore(pg), clock })
const casework = createCasework({ pg, model, tools: [...doorTools({ locks })] })
// Timers send time.passed into casework.
const timers = createTimers({ pg, casework, clock })
if (process.env.TIMERS !== 'off') timers.start()
// The world player plays Arbio's situations into the real database: only for a demo or e2e (WORLD=on, with CLOCK_FIXED_AT).
const world = process.env.WORLD === 'on' ? createWorld({ casework, locks, clock, facts: databaseFacts(pg) }) : null
const stay = createStay({ db, clock })
const playbook = createPlaybook({ db })

const app = new Hono().basePath('/api')

app.get('/health', (c) => c.json({ ok: true }))
// The server's time, so screens count due times from it (a demo's clock is fixed and moved by the world player).
app.get('/clock', (c) => c.json({ now: clock.now().toISOString(), moving: !process.env.CLOCK_FIXED_AT }))
app.route('/', sessionRoutes(sessions))
app.route('/', eventRoutes({ sessions, casework, clock }))
app.route('/', stayRoutes({ db, stay }))
if (world) app.route('/', worldRoutes({ sessions, world }))
app.route('/', playbookRoutes({ db, playbook }))

const port = Number(process.env.PORT ?? 8787)

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`server listening on http://localhost:${info.port}`)
})
