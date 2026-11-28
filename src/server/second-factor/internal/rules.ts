// The rules of the SMS code: how often one may be sent, how long it lives, how
// often it may be tried. Pure, so they are tested without a database.

/** A code lives 5 minutes (Vonage Verify's default for SMS). */
export const CODE_TTL_MS = 5 * 60_000
/** Each code may be tried 5 times; then a new one must be sent. */
export const MAX_CHECKS = 5
/** At most 3 codes per colleague in 15 minutes, and 30 seconds between two. */
export const SEND_LIMITS = { maxSends: 3, windowMs: 15 * 60_000, minGapMs: 30_000 }

export type SendLimits = typeof SEND_LIMITS

/**
 * Whether one more code may go out now, given when the colleague's earlier
 * codes went out (any order, any session): 0 when it may, else the
 * milliseconds until it may.
 */
export function sendWait(sentAt: Date[], now: Date, limits: SendLimits = SEND_LIMITS): number {
  const t = now.getTime()
  const recent = sentAt.map((d) => d.getTime()).filter((s) => s > t - limits.windowMs && s <= t).sort((a, b) => a - b)
  if (recent.length === 0) return 0
  const untilGap = recent[recent.length - 1] + limits.minGapMs - t
  const untilWindow = recent.length >= limits.maxSends ? recent[recent.length - limits.maxSends] + limits.windowMs - t : 0
  return Math.max(0, untilGap, untilWindow)
}

export type CodeState = { requestId: string | null; expiresAt: Date; checks: number; verifiedAt: Date | null }

export type CheckDecision = 'check' | 'no_code' | 'expired' | 'too_many_attempts' | 'already_verified'

/** What to do with a code typed now, given the latest code sent for this session (null: none). */
export function checkDecision(code: CodeState | null, now: Date, maxChecks: number = MAX_CHECKS): CheckDecision {
  if (!code || !code.requestId) return 'no_code'
  if (code.verifiedAt) return 'already_verified'
  if (code.checks >= maxChecks) return 'too_many_attempts'
  if (now.getTime() >= code.expiresAt.getTime()) return 'expired'
  return 'check'
}

/** A code is six digits; spaces and dashes people type are dropped. Null when it cannot be one. */
export function normalizeCode(input: string): string | null {
  const code = input.replace(/[\s-]/g, '')
  return /^[0-9]{4,10}$/.test(code) ? code : null
}

/** The number as the sign-in page shows it: only the last two digits ("•••• 53"). */
export function maskPhone(e164: string | null): string | null {
  if (!e164) return null
  return `•••• ${e164.slice(-2)}`
}
