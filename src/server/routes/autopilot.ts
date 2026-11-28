import { Hono, type Context, type Next } from 'hono'
import { DEMO_SCENARIOS, parseDemoRun } from '../../domain/autopilot/index.ts'
import type { Autopilot } from '../autopilot/index.ts'

/**
 * The demo autopilot's controls, for the login page. Mounted only by the local
 * server (main.ts) with WORLD=on, so there is nobody to sign in as yet: the
 * routes take no token. They answer only requests from this machine.
 *
 * GET  /autopilot          → { scenarios, status }
 * POST /autopilot/run      { scenario: 'S01' | 'S02', watch: 'everyone' | DemoPerson[], screen?: { width, height }, origin }
 *                          → { status }   starts the run; 409 { error: 'busy' } while one plays
 * POST /autopilot/stop     → { status }   ends the run and closes its windows
 *
 * 400 { error: 'invalid' }    an unknown scenario or person, or an origin that is not this machine
 * 403 { error: 'forbidden' }  a request from another machine
 */
export function autopilotRoutes(deps: { autopilot: Autopilot; remoteAddress: (c: Context) => string | undefined }) {
  const { autopilot } = deps
  const app = new Hono()

  const thisMachineOnly = async (c: Context, next: Next) => {
    if (!isLoopback(deps.remoteAddress(c))) return c.json({ error: 'forbidden' }, 403)
    await next()
  }
  app.use('/autopilot', thisMachineOnly)
  app.use('/autopilot/*', thisMachineOnly)

  app.get('/autopilot', (c) => c.json({ scenarios: DEMO_SCENARIOS, status: autopilot.status() }))

  app.post('/autopilot/run', async (c) => {
    const body = await c.req.json().catch(() => null)
    const run = parseDemoRun(body)
    const origin = (body as { origin?: unknown } | null)?.origin
    if (!run || typeof origin !== 'string' || !LOCAL_ORIGIN.test(origin)) return c.json({ error: 'invalid' }, 400)
    const started = autopilot.start(run, origin)
    if (!started.ok) return c.json({ error: started.error, status: autopilot.status() }, 409)
    return c.json({ status: autopilot.status() })
  })

  app.post('/autopilot/stop', (c) => {
    autopilot.stop()
    return c.json({ status: autopilot.status() })
  })

  return app
}

/** The web app on this machine: the runner's browsers open it. */
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/

/** Loopback addresses, as Node reports them. */
export function isLoopback(address: string | undefined): boolean {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}
