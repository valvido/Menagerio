import { serve } from '@hono/node-server'
import { createApp } from './app.ts'

// Local server for `npm run dev`. On Vercel, api/index.ts runs the same app.

try {
  process.loadEnvFile() // reads .env when present
} catch {
  // No .env file: use the real environment.
}

const { app, timers } = createApp()
// Timers tick on an interval here; TIMERS=off turns them off (e2e drives time itself).
if (process.env.TIMERS !== 'off') timers.start()

const port = Number(process.env.PORT ?? 8787)

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`server listening on http://localhost:${info.port}`)
})
