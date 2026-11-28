import { Hono, type Context, type Next } from 'hono'
import { DEMO_SCENARIOS, parseDemoRun } from '../../domain/autopilot/index.ts'
import type { Autopilot } from '../autopilot/index.ts'

/**
 * The demo autopilot's controls, for the login page. Mounted only by the local
 * server (main.ts) with WORLD=on, so there is nobody to sign in as yet: the
 * routes take no token. They answer only requests from this machine, addressed
 * to this machine (the Host header, against DNS rebinding), and their POSTs only
 * when the browser says they come from the web app on this machine (the Origin
 * header, which a page on another site cannot set). A run must be sent as JSON,
 * so a cross-site page cannot send it without a CORS preflight, which fails.
 *
 * GET  /autopilot          → { scenarios, status }
 * POST /autopilot/run      { scenario: 'S01' | 'S02', watch: 'everyone' | DemoPerson[], screen?: { width, height } }
 *                          → { status }   starts the run; 409 { error: 'busy' } while one plays
 * POST /autopilot/stop     → { status }   ends the run and closes its windows
 *
 * 400 { error: 'invalid' }    an unknown scenario or person, or a body that is not JSON
 * 403 { error: 'forbidden' }  a request from another machine, to another host, or a POST from another origin
 */
export function autopilotRoutes(deps: { autopilot: Autopilot; remoteAddress: (c: Context) => string | undefined }) {
  const { autopilot } = deps
  const app = new Hono()

  const thisMachineOnly = async (c: Context, next: Next) => {
    if (!isLoopback(deps.remoteAddress(c)) || !isLocalHost(c.req.header('host'))) return c.json({ error: 'forbidden' }, 403)
    if (c.req.method !== 'GET' && !LOCAL_ORIGIN.test(c.req.header('origin') ?? '')) return c.json({ error: 'forbidden' }, 403)
    await next()
  }
  app.use('/autopilot', thisMachineOnly)
  app.use('/autopilot/*', thisMachineOnly)

  app.get('/autopilot', (c) => c.json({ scenarios: DEMO_SCENARIOS, status: autopilot.status() }))

  app.post('/autopilot/run', async (c) => {
    if (!c.req.header('content-type')?.startsWith('application/json')) return c.json({ error: 'invalid' }, 400)
    const run = parseDemoRun(await c.req.json().catch(() => null))
    if (!run) return c.json({ error: 'invalid' }, 400)
    // Checked by thisMachineOnly: the web app on this machine, as the browser says.
    const origin = c.req.header('origin')!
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

/** A Host header naming this machine: localhost, 127.0.0.1 or [::1], any port. */
export function isLocalHost(host: string | undefined): boolean {
  return !!host && /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/.test(host)
}

/** Loopback addresses, as Node reports them. */
export function isLoopback(address: string | undefined): boolean {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}
