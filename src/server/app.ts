import { Hono } from 'hono'
import { createAgentModel } from './agent/index.ts'
import { createCasework } from './casework/index.ts'
import { fixedClock, systemClock } from './clock/index.ts'
import { doorTools } from './doors/index.ts'
import { databaseLockStore, simulatedLocks } from './locks/index.ts'
import { createPg } from './postgres/index.ts'
import { eventRoutes } from './routes/events.ts'
import { sessionRoutes } from './routes/session.ts'
import { stayRoutes } from './routes/stay.ts'
import { timerRoutes } from './routes/timers.ts'
import { worldRoutes } from './routes/world.ts'
import { createSessions } from './sessions/index.ts'
import { createStay } from './stay/index.ts'
import { createServiceClient } from './supabase/index.ts'
import { createTimers } from './timers/index.ts'
import { createWorld, databaseFacts } from './world/index.ts'

/**
 * Composition root: builds adapters, wires modules, maps routes to them.
 * Starts nothing and reads no .env file: `main.ts` runs it as a local server
 * and starts the timers, `api/index.ts` runs it as a Vercel Function, where a
 * scheduler calls GET /api/timers/tick instead. Both hand it the environment.
 */
export function createApp(env: NodeJS.ProcessEnv = process.env) {
  // CLOCK_FIXED_AT (an ISO time) freezes the server's clock, e.g. at the snapshot for a demo.
  const clock = env.CLOCK_FIXED_AT ? fixedClock(env.CLOCK_FIXED_AT) : systemClock
  const db = createServiceClient(env)
  const pg = createPg(env)
  const sessions = createSessions({ db, clock })
  const model = createAgentModel(env)
  console.log(`agent: ${model.name}`)
  // Locks: simulated over smart_locks until a real vendor's adapter replaces it.
  const locks = simulatedLocks({ store: databaseLockStore(pg), clock })
  const casework = createCasework({ pg, model, tools: [...doorTools({ locks })] })
  // Timers send time.passed into casework. Built here, started by whoever runs the app.
  const timers = createTimers({ pg, casework, clock })
  // The world player plays Arbio's situations into the real database: only for a demo or e2e (WORLD=on, with CLOCK_FIXED_AT).
  const world = env.WORLD === 'on' ? createWorld({ casework, locks, clock, facts: databaseFacts(pg) }) : null
  const stay = createStay({ db, clock })

  const app = new Hono().basePath('/api')

  app.get('/health', (c) => c.json({ ok: true }))
  app.route('/', sessionRoutes(sessions))
  app.route('/', eventRoutes({ sessions, casework, clock }))
  app.route('/', stayRoutes({ db, stay }))
  if (world) app.route('/', worldRoutes({ sessions, world }))
  // For a scheduler (Vercel Cron Jobs or any cron), where nothing runs between requests.
  if (env.CRON_SECRET) app.route('/', timerRoutes({ timers, secret: env.CRON_SECRET }))

  return { app, timers }
}
