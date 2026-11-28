// "Can't get in?": the chat on the sign-in page for someone who cannot sign in.
// They tell us the problem, their last name and booking code. When those check
// out, they are signed in like the form would and the agent works their case;
// when not, they leave a phone or email and the case goes to a person, flagged
// with why sign-in failed. Either way it is an event into casework.
import type { CaseEvent } from '../../domain/events/index.ts'
import type { Casework } from '../casework/index.ts'
import type { Clock } from '../clock/index.ts'
import { createAttemptLimiter, type AttemptLimits, type Sessions } from '../sessions/index.ts'

export type HelpInput = {
  /** The access token of the browser's anonymous Supabase session. */
  accessToken: string
  /** The browser's id for this request: sending it again does nothing twice. */
  requestId: string
  problem: string
  lastName?: string
  bookingCode?: string
  /**
   * A phone number or email to reach them. With it, the request goes to a
   * person (no sign-in attempt); without it, booking code and last name are checked.
   */
  contact?: string
}

export type HelpResult =
  /** Signed in: refresh the session; the problem is in the guest's chat and the agent is on it. */
  | { ok: true; status: 'signed_in'; reservationId: string; caseId: string | null }
  /** Handed to a person in Guest Communication, who reaches them at their contact. */
  | { ok: true; status: 'handed_to_person'; caseId: string }
  /** No current booking with this code and name. They can try again or leave a contact. */
  | { ok: false; reason: 'not_found' }
  | { ok: false; reason: 'too_many_attempts'; retryAfterMs: number }
  /** The token is missing, expired, forged, or a staff account's. */
  | { ok: false; reason: 'invalid_session' }
  /** Casework turned the request down (the stay ended in between). */
  | { ok: false; reason: 'refused' }
  /** Neither booking code and last name to check, nor a phone number or email to reach them at. */
  | { ok: false; reason: 'incomplete' }

export type Helpdesk = {
  /**
   * Handles one message from the "Can't get in?" chat. Checking booking code
   * and last name counts as a sign-in attempt (the same limit as the form);
   * handing to a person is limited per anonymous session too. Throws only
   * when Supabase or the database fails.
   */
  ask(input: HelpInput): Promise<HelpResult>
}

/** A phone number or an email: a person must be able to reach an unverified contact. */
export const CONTACT = /^(?:[^\s@]+@[^\s@]+\.[^\s@]+|\+?\d[\d\s()/-]{5,}\d)$/

/** Three cases for a person per anonymous session per hour: enough for a real guest, not a flood. */
export const HANDOVER_LIMITS: AttemptLimits = { maxFailures: 3, windowMs: 60 * 60_000 }

/**
 * Cases for a person from everyone not signed in, per hour. Anonymous sessions
 * cost nothing, so the per-session limit alone would let one client flood Needs you.
 */
export const ALL_HANDOVER_LIMITS: AttemptLimits = { maxFailures: 30, windowMs: 60 * 60_000 }

export function createHelpdesk(deps: {
  sessions: Pick<Sessions, 'signInGuest' | 'anonymousUserId' | 'diagnoseSignIn'>
  casework: Casework
  clock: Clock
  limits?: AttemptLimits
  /** The limit over all anonymous sessions together. */
  allLimits?: AttemptLimits
}): Helpdesk {
  const { sessions, casework, clock } = deps
  const handovers = createAttemptLimiter(deps.limits ?? HANDOVER_LIMITS, clock)
  const allHandovers = createAttemptLimiter(deps.allLimits ?? ALL_HANDOVER_LIMITS, clock)

  const event = (userId: string, input: HelpInput, body: Omit<Extract<CaseEvent, { type: 'help.requested' }>, 'id' | 'at' | 'actor' | 'type' | 'problem' | 'given'>): CaseEvent => ({
    // Per anonymous session, so one browser can never repeat (and so block) another's id.
    id: `help:${userId}:${input.requestId}`,
    at: clock.now().toISOString(),
    actor: { kind: 'system', source: 'helpdesk' },
    type: 'help.requested',
    problem: input.problem,
    given: {
      ...(input.lastName ? { lastName: input.lastName } : {}),
      ...(input.bookingCode ? { bookingCode: input.bookingCode } : {}),
      ...(input.contact ? { contact: input.contact } : {}),
    },
    ...body,
  })

  async function signIn(input: HelpInput & { lastName: string; bookingCode: string }): Promise<HelpResult> {
    const userId = await sessions.anonymousUserId(input.accessToken)
    if (!userId) return { ok: false, reason: 'invalid_session' }
    const result = await sessions.signInGuest({ accessToken: input.accessToken, bookingCode: input.bookingCode, lastName: input.lastName })
    if (!result.ok) return result.reason === 'too_many_attempts' ? result : { ok: false, reason: result.reason }
    const outcome = await casework.handle(event(userId, input, { reservationId: result.reservationId, signIn: 'matches' }))
    if (outcome.refused) return { ok: false, reason: 'refused' }
    return { ok: true, status: 'signed_in', reservationId: result.reservationId, caseId: outcome.changed.cases[0] ?? null }
  }

  async function toPerson(input: HelpInput): Promise<HelpResult> {
    const userId = await sessions.anonymousUserId(input.accessToken)
    if (!userId) return { ok: false, reason: 'invalid_session' }
    const retryAfterMs = handovers.begin(userId) || allHandovers.begin('everyone')
    if (retryAfterMs > 0) return { ok: false, reason: 'too_many_attempts', retryAfterMs }
    const diagnosis = await sessions.diagnoseSignIn({ bookingCode: input.bookingCode, lastName: input.lastName })
    // Only the server's own check ever signs someone in: a match found here still goes to a person.
    const near = 'reservationId' in diagnosis ? { nearReservationId: diagnosis.reservationId } : {}
    const outcome = await casework.handle(event(userId, input, { signIn: diagnosis.check, ...near }))
    const caseId = outcome.changed.cases[0]
    if (outcome.refused || !caseId) return { ok: false, reason: 'refused' }
    return { ok: true, status: 'handed_to_person', caseId }
  }

  return {
    async ask(input) {
      if (input.contact) return CONTACT.test(input.contact) ? toPerson(input) : { ok: false, reason: 'incomplete' }
      if (input.lastName && input.bookingCode) return signIn({ ...input, lastName: input.lastName, bookingCode: input.bookingCode })
      return { ok: false, reason: 'incomplete' }
    },
  }
}
