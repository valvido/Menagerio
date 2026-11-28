import { serve } from '@hono/node-server'
import { getConnInfo } from '@hono/node-server/conninfo'
import { createApp } from './app.ts'
import { createAutopilot, runnerProcess } from './autopilot/index.ts'
import { autopilotRoutes } from './routes/autopilot.ts'

// Local server for `npm run dev`. On Vercel, api/index.ts runs the same app.

try {
  process.loadEnvFile() // reads .env when present
} catch {
  // No .env file: use the real environment.
}

const { app, startBackground } = createApp()
// The SMS dispatcher, the insights sync and the timers run on intervals here;
// TIMERS=off turns the timers off (e2e drives time itself).
startBackground()

// The demo autopilot (login page, "Play a demo"): a local browser plays a scenario as each person.
// Only here, never on Vercel, and only for a demo (WORLD=on).
if (process.env.WORLD === 'on') {
  const autopilot = createAutopilot({ launch: runnerProcess() })
  app.route('/', autopilotRoutes({ autopilot, remoteAddress: (c) => getConnInfo(c).remote.address }))
  const closeWindows = () => {
    autopilot.stop()
    process.exit(0)
  }
  process.once('SIGINT', closeWindows)
  process.once('SIGTERM', closeWindows)
}

const port = Number(process.env.PORT ?? 8787)

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`server listening on http://localhost:${info.port}`)
})
