import { timingSafeEqual } from 'node:crypto'
import { Hono } from 'hono'

/**
 * For a scheduler, where no process keeps running between requests (a Vercel
 * Function). Supabase pg_cron (see the scheduled_tick migration), Vercel Cron
 * Jobs or any other cron sends the CRON_SECRET this way.
 *
 * GET /timers/tick
 *   Authorization: Bearer <CRON_SECRET>
 * 200 { ticked, dispatch, shipped }: one pass of the background work (timers
 *     that ran out sent into casework, due SMS sent, timeline shipped to insights).
 * 401 { error: 'unauthorized' }: no header, or the wrong secret.
 *
 * Mounted only when CRON_SECRET is set (see app.ts).
 */
export function timerRoutes(deps: { tick: () => Promise<object>; secret: string }) {
  const app = new Hono()

  app.get('/timers/tick', async (c) => {
    if (!sentSecret(c.req.header('authorization'), deps.secret)) return c.json({ error: 'unauthorized' }, 401)
    return c.json(await deps.tick())
  })

  return app
}

/** Compares in constant time, so the answer's timing gives the secret away no faster than guessing. */
function sentSecret(header: string | undefined, secret: string): boolean {
  const given = Buffer.from(header ?? '')
  const expected = Buffer.from(`Bearer ${secret}`)
  return given.length === expected.length && timingSafeEqual(given, expected)
}
