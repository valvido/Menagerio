import { Hono } from 'hono'
import type { Stay } from '../stay/index.ts'
import type { Db } from '../supabase/index.ts'

/**
 * GET /stay
 *   Authorization: Bearer <access token of a signed-in guest>
 * 200 GuestStay (see src/server/stay/guest-stay.ts): the guest's own stay.
 * 401 invalid_session: no token, or not a signed-in guest (staff read Arbio's tables themselves).
 * 401 stay_ended: the reservation was cancelled, expired or a no-show after the guest signed in.
 * 404 not_found: the reservation is gone.
 */
export function stayRoutes(deps: { db: Db; stay: Stay }) {
  const app = new Hono()

  app.get('/stay', async (c) => {
    const token = c.req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1]
    if (!token) return c.json({ error: 'invalid_session' }, 401)

    // The user record, not the token's claims: the server set app_metadata itself at guest sign-in.
    const { data, error } = await deps.db.auth.getUser(token)
    const meta = data?.user?.app_metadata ?? {}
    const reservationId = typeof meta.reservation_id === 'string' ? meta.reservation_id : null
    if (error || meta.role !== 'guest' || !reservationId) return c.json({ error: 'invalid_session' }, 401)

    const stay = await deps.stay.forReservation(reservationId)
    if (!stay) return c.json({ error: 'not_found' }, 404)
    // The session outlives the booking: the guest signs in again, and sign-in refuses it.
    if (stay === 'ended') return c.json({ error: 'stay_ended' }, 401)
    c.header('Cache-Control', 'no-store')
    return c.json(stay)
  })

  return app
}
