import { describe, expect, it } from 'vitest'
import { expiresAt, hashToken, isWellFormed, newReplyToken, tokenState } from '../index.ts'

const SENT = new Date('2026-11-28T16:40:00+01:00')
const days = (n: number) => new Date(SENT.getTime() + n * 86_400_000)
const sent = { status: 'sent' as const, token_expires_at: expiresAt(SENT) }

describe('the reply link token', () => {
  it('is long and random, and only its hash is kept', () => {
    const bytes = (n: number) => Buffer.alloc(n, 7)
    const { token, hash } = newReplyToken(bytes)
    expect({ wellFormed: isWellFormed(token), hash, differs: hash !== token }).toEqual({ wellFormed: true, hash: hashToken(token), differs: true })
  })

  it('gives two links two different tokens', () => {
    expect(newReplyToken().token).not.toBe(newReplyToken().token)
  })

  it.each([
    ['too short', 'abc'],
    ['a path', '../../etc/passwd-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'],
    ['one character too many', `${'a'.repeat(44)}`],
    ['empty', ''],
  ])('is not looked up when it is %s', (_, token) => {
    expect(isWellFormed(token)).toBe(false)
  })

  it.each([
    ['works the day it was sent', sent, SENT, 'usable'],
    ['works until just before it expires', sent, new Date(expiresAt(SENT).getTime() - 1), 'usable'],
    ['stops working when it expires', sent, expiresAt(SENT), 'expired'],
    ['stops working a week later', sent, days(8), 'expired'],
    ['says an answer arrived, even after it expired', { status: 'answered' as const, token_expires_at: expiresAt(SENT) }, days(30), 'answered'],
    ['knows no email for an unknown hash', null, SENT, 'unknown'],
    ['opens no draft', { status: 'draft' as const, token_expires_at: null }, SENT, 'unknown'],
  ])('%s', (_, row, now, state) => {
    expect(tokenState(row, now)).toBe(state)
  })
})
