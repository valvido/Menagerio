import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { atBerlin } from '../../domain/time/index.ts'
import type { Sessions } from '../sessions/index.ts'
import type { World } from '../world/index.ts'

/**
 * The world player's controls, for driving the demo. Admin only (Guest
 * Communication, Guest Experience): Authorization: Bearer <access token>.
 *
 * GET  /world                 → WorldState { now, played, upcoming }
 * POST /world/next            { situation?: 'S01' | 'S02' }
 *                             → { played: Played | null, state }   plays the next row
 * POST /world/play            { until: '23:46' | ISO time, situation? }
 *                             → { played: Played[], state }        plays every row up to `until`
 *                               ('HH:MM' is Saturday 28 Nov in Berlin; give an ISO time for Sunday or Monday)
 * POST /world/reset           → { state }   a clean day: cases, jobs, messages, events, rules and locks as seeded,
 *                                           nothing played, clock at the snapshot
 *
 * 401 { error: 'invalid_session' }   no, a forged or an expired token
 * 403 { error: 'forbidden' }         not an admin
 * 400 { error: 'invalid', issues }   a malformed body
 */
export function worldRoutes(deps: { sessions: Pick<Sessions, 'actorFor'>; world: World }) {
  const { world } = deps
  const app = new Hono()

  const situation = z.enum(['S01', 'S02']).optional()
  const until = z.union([
    z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).transform((hhmm) => atBerlin('2026-11-28', hhmm)),
    z.iso.datetime({ offset: true }).transform((iso) => new Date(iso)),
  ])
  const nextBody = z.strictObject({ situation }).default({})
  const playBody = z.strictObject({ until, situation })

  /** Null when the sender is an admin; otherwise the answer to send. */
  async function refusal(c: Context) {
    const token = c.req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1]
    const actor = token ? await deps.sessions.actorFor(token) : null
    if (!actor) return c.json({ error: 'invalid_session' }, 401)
    if (actor.kind !== 'colleague' || actor.role !== 'admin') return c.json({ error: 'forbidden' }, 403)
    return null
  }
  const body = async (c: Context) => {
    const text = await c.req.text()
    try {
      return text ? JSON.parse(text) : undefined
    } catch {
      return null
    }
  }

  app.get('/world', async (c) => (await refusal(c)) ?? c.json(world.state()))

  app.post('/world/next', async (c) => {
    const refused = await refusal(c)
    if (refused) return refused
    const parsed = nextBody.safeParse(await body(c))
    if (!parsed.success) return c.json({ error: 'invalid', issues: parsed.error.issues }, 400)
    const played = await world.next(parsed.data)
    return c.json({ played, state: world.state() })
  })

  app.post('/world/play', async (c) => {
    const refused = await refusal(c)
    if (refused) return refused
    const parsed = playBody.safeParse(await body(c))
    if (!parsed.success) return c.json({ error: 'invalid', issues: parsed.error.issues }, 400)
    const played = await world.playUntil(parsed.data.until, { situation: parsed.data.situation })
    return c.json({ played, state: world.state() })
  })

  app.post('/world/reset', async (c) => (await refusal(c)) ?? c.json({ state: await world.reset() }))

  return app
}
