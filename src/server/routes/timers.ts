import { timingSafeEqual } from 'node:crypto'
import { Hono } from 'hono'
import type { Timers } from '../timers/index.ts'

/**
 * For a scheduler, where no process keeps running between requests (a Vercel
 * Function). Vercel Cron Jobs send the project's CRON_SECRET this way; any
 * other cron can send the same header.
 *
 * GET /timers/tick
 *   Authorization: Bearer <CRON_SECRET>
 * 200 { ticked: n }: every timer that ran out by now was sent into casework.
 * 401 { error: 'unauthorized' }: no header, or the wrong secret.
 *
 * Mounted only when CRON_SECRET is set (see app.ts).
 */
export function timerRoutes(deps: { timers: Pick<Timers, 'tick'>; secret: string }) {
  const app = new Hono()

  app.get('/timers/tick', async (c) => {
    if (!sentSecret(c.req.header('authorization'), deps.secret)) return c.json({ error: 'unauthorized' }, 401)
    const outcomes = await deps.timers.tick()
    return c.json({ ticked: outcomes.length })
  })

  return app
}

/** Compares in constant time, so the answer's timing gives the secret away no faster than guessing. */
function sentSecret(header: string | undefined, secret: string): boolean {
  const given = Buffer.from(header ?? '')
  const expected = Buffer.from(`Bearer ${secret}`)
  return given.length === expected.length && timingSafeEqual(given, expected)
}
