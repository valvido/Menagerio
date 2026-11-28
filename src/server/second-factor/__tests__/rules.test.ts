import { describe, expect, it } from 'vitest'
import { checkDecision, CODE_TTL_MS, maskPhone, MAX_CHECKS, normalizeCode, pendingFromClaims, SEND_LIMITS, sendWait } from '../index.ts'

const at = (iso: string) => new Date(`2026-11-28T${iso}Z`)

describe('how often a code may be sent', () => {
  it.each([
    ['the first code goes out at once', [], at('10:00:00'), 0],
    ['a second code within 30 seconds waits for the rest of them', [at('10:00:00')], at('10:00:10'), 20_000],
    ['a second code after 30 seconds goes out', [at('10:00:00')], at('10:00:30'), 0],
    ['a fourth code within 15 minutes waits until the oldest of the three is 15 minutes old', [at('10:00:00'), at('10:01:00'), at('10:02:00')], at('10:05:00'), 10 * 60_000],
    ['a fourth code once the first is 15 minutes old goes out', [at('10:00:00'), at('10:01:00'), at('10:02:00')], at('10:15:00'), 0],
    ['codes from earlier sessions count too, in any order', [at('10:02:00'), at('10:00:00'), at('10:01:00')], at('10:03:00'), 12 * 60_000],
    ['codes older than the window are forgotten', [at('09:00:00'), at('09:01:00'), at('09:02:00')], at('10:00:00'), 0],
  ])('%s', (_, sent, now, wait) => {
    expect(sendWait(sent, now)).toBe(wait)
  })

  it('the limits are three codes per 15 minutes, 30 seconds apart', () => {
    expect(SEND_LIMITS).toEqual({ maxSends: 3, windowMs: 15 * 60_000, minGapMs: 30_000 })
  })
})

describe('what happens to a typed code', () => {
  const sent = { requestId: 'req-1', expiresAt: new Date(at('10:00:00').getTime() + CODE_TTL_MS), checks: 0, verifiedAt: null }

  it.each([
    ['a fresh code is checked', sent, at('10:04:59'), 'check'],
    ['no code was sent for this session', null, at('10:01:00'), 'no_code'],
    ['the send failed, so there is no code to check', { ...sent, requestId: null }, at('10:01:00'), 'no_code'],
    ['a code is good for 5 minutes, not a moment longer', sent, at('10:05:00'), 'expired'],
    ['the fifth try is still checked', { ...sent, checks: MAX_CHECKS - 1 }, at('10:01:00'), 'check'],
    ['after five tries the code is spent', { ...sent, checks: MAX_CHECKS }, at('10:01:00'), 'too_many_attempts'],
    ['a spent code stays spent after it expires too', { ...sent, checks: MAX_CHECKS }, at('10:09:00'), 'too_many_attempts'],
    ['a code already used answers that it was', { ...sent, checks: 1, verifiedAt: at('10:01:00') }, at('10:02:00'), 'already_verified'],
  ] as const)('%s', (_, code, now, decision) => {
    expect(checkDecision(code, now)).toBe(decision)
  })

  it.each([
    ['123456', '123456'],
    [' 123 456 ', '123456'],
    ['123-456', '123456'],
    ['12345a', null],
    ['', null],
  ])('reads %j as %j', (typed, code) => {
    expect(normalizeCode(typed)).toBe(code)
  })
})

describe('what the sign-in page is told', () => {
  it('shows only the last two digits of the number', () => {
    expect([maskPhone('+491713920053'), maskPhone(null)]).toEqual(['•••• 53', null])
  })
})

describe('which tokens wait for a code', () => {
  const claims = {
    sub: '5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a01',
    session_id: '2b1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a01',
    app_metadata: { second_factor: 'pending', provider: 'email' },
  }

  it('a colleague whose token says pending gets their user and session', () => {
    expect(pendingFromClaims(claims)).toEqual({ userId: claims.sub, sessionId: claims.session_id })
  })

  it.each([
    ['a token with a role', { ...claims, app_metadata: { role: 'admin' } }],
    ['an anonymous session', { ...claims, is_anonymous: true }],
    ['a token without a session', { ...claims, session_id: undefined }],
    ['no token', null],
  ])('%s does not', (_, input) => {
    expect(pendingFromClaims(input)).toBeNull()
  })
})
