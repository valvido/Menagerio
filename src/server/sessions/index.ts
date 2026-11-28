import { berlinDate, type Clock } from '../clock/index.ts'
import type { Db } from '../supabase/index.ts'
import type { Actor } from '../../domain/events/index.ts'
import { actorFromClaims, type TokenClaims } from './internal/actor.ts'
import { createAttemptLimiter, type AttemptLimits } from './internal/attempts.ts'
import { bookingCodePattern, diagnoseSignIn, findGuestReservation, NOT_CURRENT_STATES, type SignInDiagnosis } from './internal/match.ts'

export { actorFromClaims, type TokenClaims } from './internal/actor.ts'
export { diagnoseSignIn, findGuestReservation, NOT_CURRENT_STATES, type ReservationForSignIn, type SignInDiagnosis } from './internal/match.ts'
export { createAttemptLimiter, type AttemptLimits } from './internal/attempts.ts'

export type GuestSignInInput = {
  /** The access token of the browser's anonymous Supabase session. */
  accessToken: string
  bookingCode: string
  lastName: string
}

export type GuestSignIn =
  | { ok: true; reservationId: string }
  /** The token is missing, expired, forged, or belongs to a staff account. */
  | { ok: false; reason: 'invalid_session' }
  /** No current reservation with this booking code and last name. Never says which of the two was wrong. */
  | { ok: false; reason: 'not_found' }
  | { ok: false; reason: 'too_many_attempts'; retryAfterMs: number }

export type Sessions = {
  /**
   * Turns an anonymous session into a guest of one current reservation: on a
   * match it sets app_metadata { role: 'guest', reservation_id } on the
   * account, and the access token hook carries both into every token from the
   * next refresh on. The browser must refresh its session afterwards.
   * Throws only when Supabase itself fails.
   */
  signInGuest(input: GuestSignInInput): Promise<GuestSignIn>
  /**
   * Who sends an event with this access token: a guest of their reservation,
   * or a colleague with person and team. Null when the token is missing,
   * expired or forged, or carries no role, or Supabase could not verify it.
   */
  actorFor(accessToken: string): Promise<Actor | null>
  /** The id of the anonymous session this token belongs to; null for a missing, expired or forged token, or a staff account. */
  anonymousUserId(accessToken: string): Promise<string | null>
  /**
   * Why this booking code and last name do (or do not) sign in: for Guest
   * Communication, never for the person who typed them. Counts no attempt.
   * Throws only when Supabase itself fails.
   */
  diagnoseSignIn(input: { bookingCode?: string; lastName?: string }): Promise<SignInDiagnosis>
}

/** Five tries per anonymous session per 15 minutes; a success starts afresh. */
export const DEFAULT_LIMITS: AttemptLimits = { maxFailures: 5, windowMs: 15 * 60_000 }

export function createSessions(deps: { db: Db; clock: Clock; limits?: AttemptLimits }): Sessions {
  const { db, clock } = deps
  const attempts = createAttemptLimiter(deps.limits ?? DEFAULT_LIMITS, clock)

  return {
    async signInGuest({ accessToken, bookingCode, lastName }) {
      const { data, error: tokenError } = await db.auth.getUser(accessToken)
      const user = data?.user
      if (tokenError || !user || !user.is_anonymous) return { ok: false, reason: 'invalid_session' }

      // Per anonymous session; Supabase limits how many of those one address can open.
      const retryAfterMs = attempts.begin(user.id)
      if (retryAfterMs > 0) return { ok: false, reason: 'too_many_attempts', retryAfterMs }

      const codePattern = bookingCodePattern(bookingCode)
      if (!codePattern) return { ok: false, reason: 'not_found' }

      // Only the rows with this booking code: a read returns at most max_rows,
      // so reading every current reservation would miss some once there are more.
      const now = clock.now()
      const { data: reservations, error } = await db
        .from('reservations')
        .select('resource_id, channel_reservation_id, lifecycle_state, departure_date, guest_last_name')
        .filter('channel_reservation_id', 'imatch', codePattern)
        .not('lifecycle_state', 'in', `(${NOT_CURRENT_STATES.join(',')})`)
        .gte('departure_date', berlinDate(now))
      if (error) throw new Error(`reading reservations failed: ${error.message}`)

      const reservationId = findGuestReservation(reservations, { bookingCode, lastName }, now)
      if (!reservationId) return { ok: false, reason: 'not_found' }

      const { error: updateError } = await db.auth.admin.updateUserById(user.id, {
        app_metadata: { role: 'guest', reservation_id: reservationId },
      })
      if (updateError) throw new Error(`upgrading the guest session failed: ${updateError.message}`)
      attempts.succeeded(user.id)
      return { ok: true, reservationId }
    },

    async anonymousUserId(accessToken) {
      const { data, error } = await db.auth.getUser(accessToken)
      const user = data?.user
      return !error && user?.is_anonymous ? user.id : null
    },

    async diagnoseSignIn(input) {
      const codePattern = input.bookingCode ? bookingCodePattern(input.bookingCode) : null
      if (!input.bookingCode?.trim()) return diagnoseSignIn([], input, clock.now())
      if (!codePattern) return { check: 'code_not_found' }
      const { data: reservations, error } = await db
        .from('reservations')
        .select('resource_id, channel_reservation_id, lifecycle_state, departure_date, guest_last_name')
        .filter('channel_reservation_id', 'imatch', codePattern)
        .order('departure_date', { ascending: false })
        .limit(20)
      if (error) throw new Error(`reading reservations failed: ${error.message}`)
      return diagnoseSignIn(reservations, input, clock.now())
    },

    async actorFor(accessToken) {
      // Verifies the signature (or asks Supabase, for symmetric keys) before trusting the claims.
      const { data, error } = await db.auth.getClaims(accessToken)
      if (error || !data) return null
      return actorFromClaims(data.claims as TokenClaims)
    },
  }
}
