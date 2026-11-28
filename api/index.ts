import { handle } from 'hono/vercel'
import { createApp } from '../src/server/app.ts'

// The Vercel Function behind every /api/* request (vercel.json rewrites them
// here). Environment variables come from the Vercel project settings, never
// from a .env file. Locally, `npm run dev` runs the same app from main.ts.
// Timers are not started: nothing runs between requests on Vercel, so a
// scheduler calls GET /api/timers/tick with the CRON_SECRET (see README).
const { app } = createApp()
const handler = handle(app)

export const GET = handler
export const POST = handler
export const PUT = handler
export const PATCH = handler
export const DELETE = handler
export const OPTIONS = handler
