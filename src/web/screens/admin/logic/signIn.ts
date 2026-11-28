// The "Couldn't sign in" flag on a case: someone asked for help in the
// "Can't get in?" chat on the sign-in page. Casework records it as a
// sign_in_trouble event with what they gave and why sign-in failed.
import type { EventRow } from './timeline'

export type SignInTrouble = {
  /** What happened, e.g. "Couldn't sign in and could not be verified". */
  summary: string
  /** Why sign-in failed, as the server found it. */
  why: string | null
  lastName: string | null
  bookingCode: string | null
  /** A phone number or email to reach them (unverified contacts). */
  contact: string | null
}

const str = (value: unknown) => (typeof value === 'string' && value ? value : null)

/** The latest sign-in flag among a case's events, or null when sign-in was never a problem. */
export function signInTrouble(events: readonly EventRow[]): SignInTrouble | null {
  const flag = [...events].reverse().find((e) => e.kind === 'sign_in_trouble')
  if (!flag) return null
  const data = (flag.data ?? {}) as { given?: Record<string, unknown> }
  const given = data.given && typeof data.given === 'object' ? data.given : {}
  return {
    summary: flag.summary,
    why: flag.why,
    lastName: str(given.lastName),
    bookingCode: str(given.bookingCode),
    contact: str(given.contact),
  }
}
