import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'
import { fixedClock } from '../../clock/index.ts'
import { createPg, type Pg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createSecondFactor, FAKE_CODE, fakeCodes, isDemoAccount, type Pending } from '../index.ts'

// Against the local database (npm run db:reset), rolled back after each test:
// the demo accounts from supabase/seed_app.sql and the access token hook.

const root = createPg()
afterAll(() => root.end())

const AYLIN = '5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a01' // Guest Communication → admin, no phone in people
const SOPHIE = '5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a06' // Property Management Berlin → management, +49 171 39200 53
const FELIX = '5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a08' // Central Ops
const NADIA = '5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a09' // FinOps
const FRAU_WEISS = '5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a0a' // owner

function setup(pg: Pg, options: { required?: boolean; needsPhone?: boolean; demoSmsTo?: string | null; demoSignIn?: boolean } = {}) {
  const clock = fixedClock('2026-11-28T10:00:00+01:00')
  const codes = fakeCodes({ needsPhone: options.needsPhone })
  const secondFactor = createSecondFactor({ pg, codes, clock, required: options.required ?? true, readClaims: async () => null, demoSmsTo: options.demoSmsTo, demoSignIn: options.demoSignIn })
  return { clock, codes, secondFactor }
}

/** What the access token hook puts in app_metadata for this user and session. */
async function hook(pg: Pg, userId: string, sessionId: string) {
  const [row] = await pg.transaction(
    (tx) => tx<{ meta: Record<string, unknown> }[]>`
      select private.custom_access_token_hook(jsonb_build_object('user_id', ${userId}::text,
        'claims', jsonb_build_object('session_id', ${sessionId}::text, 'app_metadata', '{}'::jsonb))) -> 'claims' -> 'app_metadata' as meta`,
  )
  return row.meta
}

const session = (userId: string): Pending => ({ userId, sessionId: randomUUID() })

describe('who must type a code', () => {
  it.each([
    ['an admin', AYLIN],
    ['a management colleague', SOPHIE],
    ['Central Ops', FELIX],
    ['FinOps', NADIA],
  ])('with 2FA on, %s gets no role, person or team until the code is typed', (_, userId) =>
    rolledBack(root, async (pg) => {
      await setup(pg).secondFactor.applySetting()
      expect(await hook(pg, userId, randomUUID())).toEqual({ second_factor: 'pending' })
    }))

  it('an owner signs in with the password alone', () =>
    rolledBack(root, async (pg) => {
      await setup(pg).secondFactor.applySetting()
      expect(await hook(pg, FRAU_WEISS, randomUUID())).toEqual({ role: 'owner', person_id: '7744564f62565b04b93a2314' })
    }))

  it('with 2FA off, a colleague gets their role straight away, as before', () =>
    rolledBack(root, async (pg) => {
      await setup(pg, { required: false }).secondFactor.applySetting()
      expect((await hook(pg, AYLIN, randomUUID())).role).toBe('admin')
    }))

  it('with 2FA off, nobody is sent a code', () =>
    rolledBack(root, async (pg) => {
      const { secondFactor, codes } = setup(pg, { required: false })
      await secondFactor.applySetting()
      expect({ result: await secondFactor.send(session(AYLIN)), sent: codes.sentTo }).toEqual({ result: { ok: false, reason: 'not_needed' }, sent: [] })
    }))

  it('an owner is never sent a code', () =>
    rolledBack(root, async (pg) => {
      const { secondFactor } = setup(pg)
      await secondFactor.applySetting()
      expect(await secondFactor.send(session(FRAU_WEISS))).toEqual({ ok: false, reason: 'not_needed' })
    }))
})

describe('typing the code', () => {
  it('the right code gives this session its role, and only this session', () =>
    rolledBack(root, async (pg) => {
      const { secondFactor } = setup(pg)
      await secondFactor.applySetting()
      const me = session(AYLIN)
      const sent = await secondFactor.send(me)
      const verified = await secondFactor.verify({ ...me, code: FAKE_CODE })
      expect({
        sent,
        verified,
        thisSession: (await hook(pg, AYLIN, me.sessionId)).role,
        otherSession: await hook(pg, AYLIN, randomUUID()),
      }).toEqual({
        sent: { ok: true, sentTo: null, expiresAt: new Date('2026-11-28T10:05:00+01:00'), devCode: FAKE_CODE },
        verified: { ok: true },
        thisSession: 'admin',
        otherSession: { second_factor: 'pending' },
      })
    }))

  it('a session cannot use a code sent to another colleague', () =>
    rolledBack(root, async (pg) => {
      const { secondFactor } = setup(pg)
      await secondFactor.applySetting()
      const sophie = session(SOPHIE)
      await secondFactor.send(sophie)
      expect(await secondFactor.verify({ userId: AYLIN, sessionId: sophie.sessionId, code: FAKE_CODE })).toEqual({ ok: false, reason: 'no_code' })
    }))

  it('a wrong code says how many tries are left', () =>
    rolledBack(root, async (pg) => {
      const { secondFactor } = setup(pg)
      await secondFactor.applySetting()
      const me = session(AYLIN)
      await secondFactor.send(me)
      expect(await secondFactor.verify({ ...me, code: '000000' })).toEqual({ ok: false, reason: 'wrong_code', attemptsLeft: 4 })
    }))

  it('after five wrong codes even the right one is refused, until a new code is sent', () =>
    rolledBack(root, async (pg) => {
      const { secondFactor, clock } = setup(pg)
      await secondFactor.applySetting()
      const me = session(AYLIN)
      await secondFactor.send(me)
      const answers = []
      for (let i = 0; i < 5; i++) answers.push(await secondFactor.verify({ ...me, code: '000000' }))
      const rightCode = await secondFactor.verify({ ...me, code: FAKE_CODE })
      clock.advance(30_000)
      await secondFactor.send(me)
      const afterNewCode = await secondFactor.verify({ ...me, code: FAKE_CODE })
      expect({ last: answers.at(-1), rightCode, afterNewCode, role: (await hook(pg, AYLIN, me.sessionId)).role }).toEqual({
        last: { ok: false, reason: 'too_many_attempts' },
        rightCode: { ok: false, reason: 'too_many_attempts' },
        afterNewCode: { ok: true },
        role: 'admin',
      })
    }))

  it('a code typed after 5 minutes has expired', () =>
    rolledBack(root, async (pg) => {
      const { secondFactor, clock } = setup(pg)
      await secondFactor.applySetting()
      const me = session(AYLIN)
      await secondFactor.send(me)
      clock.advance(5 * 60_000)
      expect({ verified: await secondFactor.verify({ ...me, code: FAKE_CODE }), meta: await hook(pg, AYLIN, me.sessionId) }).toEqual({
        verified: { ok: false, reason: 'expired' },
        meta: { second_factor: 'pending' },
      })
    }))

  it('only the latest code counts', () =>
    rolledBack(root, async (pg) => {
      const { secondFactor, clock } = setup(pg)
      await secondFactor.applySetting()
      const me = session(AYLIN)
      await secondFactor.send(me)
      clock.advance(4 * 60_000)
      await secondFactor.send(me)
      clock.advance(2 * 60_000) // the first code has expired, the second has not
      expect(await secondFactor.verify({ ...me, code: FAKE_CODE })).toEqual({ ok: true })
    }))
})

describe('how often codes are sent', () => {
  it('a second code within 30 seconds is refused, with how long to wait', () =>
    rolledBack(root, async (pg) => {
      const { secondFactor, clock, codes } = setup(pg)
      await secondFactor.applySetting()
      const me = session(AYLIN)
      await secondFactor.send(me)
      clock.advance(10_000)
      expect({ again: await secondFactor.send(me), sent: codes.sentTo.length }).toEqual({ again: { ok: false, reason: 'too_many_sends', retryAfterMs: 20_000 }, sent: 1 })
    }))

  it('a fourth code in 15 minutes is refused, also from a new session', () =>
    rolledBack(root, async (pg) => {
      const { secondFactor, clock } = setup(pg)
      await secondFactor.applySetting()
      for (let i = 0; i < 3; i++) {
        await secondFactor.send(session(AYLIN))
        clock.advance(60_000)
      }
      expect(await secondFactor.send(session(AYLIN))).toEqual({ ok: false, reason: 'too_many_sends', retryAfterMs: 12 * 60_000 })
    }))
})

describe('where the code goes', () => {
  it('to the colleague’s phone from the people directory', () =>
    rolledBack(root, async (pg) => {
      const { secondFactor, codes } = setup(pg, { needsPhone: true })
      await secondFactor.applySetting()
      const sent = await secondFactor.send(session(SOPHIE))
      expect({ sentTo: sent.ok && sent.sentTo, to: codes.sentTo }).toEqual({ sentTo: '•••• 53', to: ['+491713920053'] })
    }))

  it('to DEMO_SMS_TO instead, when it is set', () =>
    rolledBack(root, async (pg) => {
      const { secondFactor, codes } = setup(pg, { needsPhone: true, demoSmsTo: '+491700000001' })
      await secondFactor.applySetting()
      await secondFactor.send(session(SOPHIE))
      await secondFactor.send(session(AYLIN))
      expect(codes.sentTo).toEqual(['+491700000001', '+491700000001'])
    }))

  it('a colleague without a phone number cannot get a real SMS', () =>
    rolledBack(root, async (pg) => {
      const { secondFactor, codes } = setup(pg, { needsPhone: true })
      await secondFactor.applySetting()
      expect({ result: await secondFactor.send(session(AYLIN)), sent: codes.sentTo }).toEqual({ result: { ok: false, reason: 'no_phone' }, sent: [] })
    }))
})

describe('the Demo button', () => {
  it('a seeded demo colleague skips the code: no SMS, and the session gets its role', () =>
    rolledBack(root, async (pg) => {
      const { secondFactor, codes } = setup(pg, { demoSignIn: true })
      await secondFactor.applySetting()
      const me = session(SOPHIE)
      expect(await secondFactor.skipForDemo(me)).toEqual({ ok: true })
      expect({ role: (await hook(pg, SOPHIE, me.sessionId)).role, sent: codes.sentTo }).toEqual({ role: 'management', sent: [] })
    }))

  it('skipping does not use up the colleague’s codes', () =>
    rolledBack(root, async (pg) => {
      const { secondFactor } = setup(pg, { demoSignIn: true })
      await secondFactor.applySetting()
      for (let i = 0; i < 4; i++) await secondFactor.skipForDemo(session(AYLIN))
      expect((await secondFactor.send(session(AYLIN))).ok).toBe(true)
    }))

  it('with DEMO_SIGN_IN=off, demo colleagues type the code like anyone else', () =>
    rolledBack(root, async (pg) => {
      const { secondFactor } = setup(pg, { demoSignIn: false })
      await secondFactor.applySetting()
      const me = session(AYLIN)
      expect(await secondFactor.skipForDemo(me)).toEqual({ ok: false, reason: 'not_demo' })
      expect(await hook(pg, AYLIN, me.sessionId)).toEqual({ second_factor: 'pending' })
    }))

  it.each([
    ['aylin.demir@arbio.example', true],
    ['Aylin.Demir@ARBIO.example', true],
    ['aylin.demir@arbio.com', false],
    ['someone@arbio.example.com', false],
    [null, false],
  ])('only seeded demo accounts may skip: %s → %s', (email, demo) => expect(isDemoAccount(email)).toBe(demo))
})
