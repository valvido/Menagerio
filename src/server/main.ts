import { serve } from '@hono/node-server'
import { Hono } from 'hono'

// Composition root: builds adapters, wires modules, maps routes to them.

try {
  process.loadEnvFile() // reads .env when present
} catch {
  // No .env file: use the real environment.
}

const app = new Hono().basePath('/api')

app.get('/health', (c) => c.json({ ok: true }))

const port = Number(process.env.PORT ?? 8787)

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`server listening on http://localhost:${info.port}`)
})
