// The reply link's one-time token. The building management has no login: the
// link is their only key, so it is long and random, and only its hash is
// stored. It expires, and the first answer uses it up.
import { createHash, randomBytes } from 'node:crypto'
import { REPLY_LINK_DAYS } from '../../../domain/building/index.ts'

/** 32 random bytes, base64url: 43 characters. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/

/** The sha256 of a token, hex: what building_emails.token_hash stores. */
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

/** A new token and its hash. `random` is for tests; the app uses the system's secure random bytes. */
export function newReplyToken(random: (size: number) => Buffer = randomBytes): { token: string; hash: string } {
  const token = random(32).toString('base64url')
  return { token, hash: hashToken(token) }
}

/** Whether a link's token has the shape we hand out: anything else is not looked up at all. */
export const isWellFormed = (token: string) => TOKEN.test(token)

/** When a token sent at `sentAt` stops working. */
export const expiresAt = (sentAt: Date) => new Date(sentAt.getTime() + REPLY_LINK_DAYS * 86_400_000)

/** An email as the token finds it: null when no email has this token's hash. */
export type TokenRow = { status: 'draft' | 'sent' | 'answered'; token_expires_at: Date | null } | null

/**
 * What the link can do at `now`: answer (usable), or why not. An answered
 * email says so even after it expired, so the building management reads that
 * their answer arrived.
 */
export function tokenState(row: TokenRow, now: Date): 'usable' | 'unknown' | 'expired' | 'answered' {
  if (!row || row.status === 'draft' || !row.token_expires_at) return 'unknown'
  if (row.status === 'answered') return 'answered'
  return row.token_expires_at.getTime() > now.getTime() ? 'usable' : 'expired'
}
