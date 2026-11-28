import { Hono, type Context } from 'hono'
import { z } from 'zod'
import type { Language } from '../language/index.ts'
import type { Sessions } from '../sessions/index.ts'

/**
 * The case page's language help (design/screens/Admin-Ticket), over the same
 * language seam as Live assist. Admins only: Authorization: Bearer <access token>.
 * Nothing is stored: the colleague still edits and sends the draft through casework.
 *
 * POST /language/rewrite    { text, how: 'shorter' | 'warmer' } → { text }
 *   the agent's draft rewritten, in its own language
 * POST /language/translate  { texts: string[] (1–20), to: ISO 639-1 } → { translations: { text, from }[] }
 *   the guest's messages into English for the colleague, or the draft into the guest's language
 *
 * 400 invalid · 401 invalid_session · 403 forbidden (not an admin)
 */
export function languageRoutes(deps: { sessions: Pick<Sessions, 'actorFor'>; language: Language }) {
  const { language } = deps
  const app = new Hono()
  const text = z.string().trim().min(1).max(2000)
  const rewriteBody = z.strictObject({ text, how: z.enum(['shorter', 'warmer']) })
  const translateBody = z.strictObject({ texts: z.array(text).min(1).max(20), to: z.string().regex(/^[a-z]{2,3}$/) })

  /** Null when an admin asks, otherwise the answer to send. */
  async function notAdmin(c: Context): Promise<Response | null> {
    const token = c.req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1]
    const actor = token ? await deps.sessions.actorFor(token) : null
    if (!actor) return c.json({ error: 'invalid_session' }, 401)
    if (actor.kind !== 'colleague' || actor.role !== 'admin') return c.json({ error: 'forbidden' }, 403)
    return null
  }
  const body = async <T>(c: Context, schema: z.ZodType<T>) => schema.safeParse(await c.req.json().catch(() => undefined))

  app.post('/language/rewrite', async (c) => {
    const refused = await notAdmin(c)
    if (refused) return refused
    const parsed = await body(c, rewriteBody)
    if (!parsed.success) return c.json({ error: 'invalid', issues: parsed.error.issues }, 400)
    return c.json({ text: await language.rewrite(parsed.data.text, parsed.data.how) })
  })

  app.post('/language/translate', async (c) => {
    const refused = await notAdmin(c)
    if (refused) return refused
    const parsed = await body(c, translateBody)
    if (!parsed.success) return c.json({ error: 'invalid', issues: parsed.error.issues }, 400)
    const { texts, to } = parsed.data
    return c.json({ translations: await Promise.all(texts.map((t) => language.translate(t, to))) })
  })

  return app
}
