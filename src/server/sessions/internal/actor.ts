import type { Actor } from '../../../domain/events/index.ts'

/** The claims of a verified access token that decide who is speaking. */
export type TokenClaims = {
  is_anonymous?: unknown
  app_metadata?: { role?: unknown; person_id?: unknown; team_id?: unknown; reservation_id?: unknown } | null
}

const PERSON_ID = /^[0-9a-f]{24}$/
const RESERVATION_ID = /^rsv-[0-9a-f]+$/

/**
 * Who sends an event, from the access token hook's claims: a guest speaks for
 * the reservation our server checked (anonymous sessions only); a colleague is
 * the person and team the hook found (admin, management, central_ops, finops);
 * a flat's owner is the owner record the hook found (no team). Anything else,
 * including a session without a role yet, is nobody (null).
 */
export function actorFromClaims(claims: TokenClaims): Actor | null {
  const meta = claims.app_metadata ?? {}
  const role = meta.role
  if (role === 'guest') {
    const reservationId = meta.reservation_id
    if (claims.is_anonymous !== true || typeof reservationId !== 'string' || !RESERVATION_ID.test(reservationId)) return null
    return { kind: 'guest', reservationId }
  }
  if (role === 'admin' || role === 'management' || role === 'central_ops' || role === 'finops') {
    const { person_id: personId, team_id: teamId } = meta
    if (typeof personId !== 'string' || !PERSON_ID.test(personId)) return null
    if (typeof teamId !== 'string' || !PERSON_ID.test(teamId)) return null
    return { kind: 'colleague', personId, teamId, role }
  }
  if (role === 'owner') {
    const personId = meta.person_id
    if (claims.is_anonymous === true || typeof personId !== 'string' || !PERSON_ID.test(personId)) return null
    return { kind: 'owner', personId }
  }
  return null
}
