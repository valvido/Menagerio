import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { MAX_PHOTO_BYTES } from '../../domain/photos/index.ts'
import type { Photos } from '../photos/index.ts'
import type { Sessions } from '../sessions/index.ts'

/**
 * POST /photos
 *   Authorization: Bearer <Supabase access token of a guest>
 *   body: the photo's bytes (JPEG, PNG or WebP), at most MAX_PHOTO_BYTES
 *   Stores it in the guest's reservation folder. The guest then sends
 *   guest.said with the returned path in `photos`.
 *
 * 201 { path }
 * 401 { error: 'invalid_session' }    no, a forged or an expired token
 * 403 { error: 'forbidden' }          not a guest: only guests attach photos
 * 413 { error: 'too_large' }          more than MAX_PHOTO_BYTES
 * 415 { error: 'not_an_image' }       the bytes are not a JPEG, PNG or WebP
 * 400 { error: 'empty' }              no bytes
 */
export function photoRoutes(deps: { sessions: Pick<Sessions, 'actorFor'>; photos: Photos }) {
  const app = new Hono()

  app.post(
    '/photos',
    bodyLimit({ maxSize: MAX_PHOTO_BYTES, onError: (c) => c.json({ error: 'too_large' }, 413) }),
    async (c) => {
      const token = c.req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1]
      const actor = token ? await deps.sessions.actorFor(token) : null
      if (!actor) return c.json({ error: 'invalid_session' }, 401)
      if (actor.kind !== 'guest') return c.json({ error: 'forbidden' }, 403)

      const saved = await deps.photos.save(actor.reservationId, new Uint8Array(await c.req.arrayBuffer()))
      if (!saved.ok) return c.json({ error: saved.reason }, saved.reason === 'too_large' ? 413 : saved.reason === 'not_an_image' ? 415 : 400)
      return c.json({ path: saved.path }, 201)
    },
  )

  return app
}
