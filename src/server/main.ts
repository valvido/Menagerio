import { serve } from '@hono/node-server'
import { createApp } from './app.ts'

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


const port = Number(process.env.PORT ?? 8787)

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`server listening on http://localhost:${info.port}`)
})
