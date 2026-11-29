// Second factor at sign-in (package 9, Vonage 2FA): after the password, a
// colleague (admin, management, central_ops, finops) types a code we sent by
// SMS. The access token hook holds back their role until this module has
// marked the code for their session as verified (migration
// staff_second_factor), so the check is enforced by the database, not by the
// browser. Owners and guests never get a code.
//
// The code seam has a real adapter (Vonage Verify v2) and a fake (fixed code
// FAKE_CODE, written to the server log and handed to the sign-in page).
import type { Clock } from '../clock/index.ts'
import { smsFromEnv, toE164 } from '../dispatch/index.ts'
import type { Pg } from '../postgres/index.ts'
import { fakeCodes } from './internal/fake.ts'
import { checkDecision, type CheckDecision, CODE_TTL_MS, maskPhone, MAX_CHECKS, normalizeCode, sendWait, SEND_LIMITS, type SendLimits } from './internal/rules.ts'
import { vonageVerify } from './internal/vonage.ts'

export { fakeCodes, FAKE_CODE, type FakeCodes } from './internal/fake.ts'
export { checkDecision, CODE_TTL_MS, maskPhone, MAX_CHECKS, normalizeCode, sendWait, SEND_LIMITS, type CheckDecision, type CodeState, type SendLimits } from './internal/rules.ts'

/** Sends and checks codes. */
export type CodeSender = {
  name: string
  /** Whether it needs a phone number to send to (the fake does not). */
  needsPhone: boolean
  /** Sends a new code. Answers the provider's id for it, and the code itself only for the fake. Throws when not accepted. */
  start(to: string | null): Promise<{ requestId: string; devCode?: string }>
  /** Whether `code` is the one sent for `requestId`; 'expired' when the provider no longer knows it. Throws when the provider fails. */
  check(requestId: string, code: string): Promise<'ok' | 'wrong' | 'expired'>
  /** Stops a code that is no longer needed (a new one was sent). */
  cancel(requestId: string): Promise<void>
}

/** A signed-in session that still has to type its code. */
export type Pending = { userId: string; sessionId: string }

export type SendResult =
  | { ok: true; sentTo: string | null; expiresAt: Date; devCode: string | null }
  /** This session needs no code (not a colleague, 2FA is off, or already verified). */
  | { ok: false; reason: 'not_needed' }
  /** Neither the colleague nor DEMO_SMS_TO has a phone number to send to. */
  | { ok: false; reason: 'no_phone' }
  | { ok: false; reason: 'too_many_sends'; retryAfterMs: number }
  /** The provider did not accept it. The send still counts towards the limit. */
  | { ok: false; reason: 'send_failed' }

export type VerifyResult =
  | { ok: true }
  | { ok: false; reason: 'wrong_code'; attemptsLeft: number }
  | { ok: false; reason: 'no_code' | 'expired' | 'too_many_attempts' }

export type SecondFactor = {
  /** The adapter's name, for the log and /api/health. */
  name: string
  /** Whether colleagues must type a code (STAFF_2FA): null leaves the database's setting alone. */
  required: boolean | null
  /** Writes `required` where the access token hook reads it, unless it is null. Run once when the server starts. */
  applySetting(): Promise<void>
  /** The session behind an access token, when its token says the code is still to come; null otherwise or for a bad token. */
  pendingFor(accessToken: string): Promise<Pending | null>
  /** Sends a code for this session, within the send limits. Throws only when the database fails. */
  send(who: Pending): Promise<SendResult>
  /** Checks a typed code against the latest one sent for this session; on success the next token refresh carries the role. */
  verify(who: Pending & { code: string }): Promise<VerifyResult>
  /**
   * The Demo button (DEMO_SIGN_IN, on unless 'off'): a seeded demo colleague
   * (DEMO_EMAIL_DOMAIN, whose password is public in seed_app.sql) skips the
   * code, and the next token refresh carries its role. No SMS goes out.
   */
  skipForDemo(who: Pending): Promise<{ ok: true } | { ok: false; reason: 'not_needed' | 'not_demo' }>
}

/** The seeded demo colleagues' email domain (.example never delivers, so no real person has it). */
export const DEMO_EMAIL_DOMAIN = '@arbio.example'

/** Whether an account is one of the seeded demo colleagues. */
export function isDemoAccount(email: string | null | undefined): boolean {
  return typeof email === 'string' && email.toLowerCase().endsWith(DEMO_EMAIL_DOMAIN)
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const COLLEAGUE_ROLES = ['admin', 'management', 'central_ops', 'finops']

/** The pending session a verified token's claims stand for, or null. */
export function pendingFromClaims(claims: Record<string, unknown> | null | undefined): Pending | null {
  if (!claims || claims.is_anonymous === true) return null
  const meta = (claims.app_metadata ?? {}) as Record<string, unknown>
  const userId = claims.sub
  const sessionId = claims.session_id
  if (meta.second_factor !== 'pending') return null
  if (typeof userId !== 'string' || !UUID.test(userId) || typeof sessionId !== 'string' || !UUID.test(sessionId)) return null
  return { userId, sessionId }
}

export function createSecondFactor(deps: {
  pg: Pg
  codes: CodeSender
  clock: Clock
  required: boolean | null
  /** Verifies an access token and answers its claims; null when it is missing, expired or forged. */
  readClaims: (accessToken: string) => Promise<Record<string, unknown> | null>
  /** DEMO_SMS_TO: every code goes to this number instead (the data pack's numbers are fake). */
  demoSmsTo?: string | null
  /** Whether seeded demo colleagues may skip the code (skipForDemo). Off unless set. */
  demoSignIn?: boolean
  sendLimits?: SendLimits
  onError?: (error: unknown) => void
}): SecondFactor {
  const { pg, codes, clock } = deps
  const limits = deps.sendLimits ?? SEND_LIMITS

  /** Whether this colleague must still type a code for this session, and their phone number. */
  async function needs(who: Pending): Promise<{ needed: false } | { needed: true; phone: string | null }> {
    return pg.transaction(async (tx) => {
      const [row] = await tx<{ meta: Record<string, unknown> | null; required: boolean | null; verified: boolean }[]>`
        select private.role_claims_hook(jsonb_build_object('user_id', ${who.userId}::text, 'claims', '{}'::jsonb)) -> 'claims' -> 'app_metadata' as meta,
               (select required from private.second_factor_settings) as required,
               exists (select 1 from private.second_factor_codes
                       where user_id = ${who.userId} and session_id = ${who.sessionId} and verified_at is not null) as verified`
      const role = row?.meta?.role
      if (!row?.required || row.verified || typeof role !== 'string' || !COLLEAGUE_ROLES.includes(role)) return { needed: false }
      const [person] = await tx<{ contacts: { type?: unknown; value?: unknown }[] | null }[]>`
        select doc -> 'contacts' as contacts from people where id = ${String(row.meta?.person_id)}`
      const phone = (person?.contacts ?? [])
        .map((c) => (c.type === 'phone' && typeof c.value === 'string' ? toE164(c.value) : null))
        .find((p) => p !== null)
      return { needed: true, phone: phone ?? null }
    })
  }

  return {
    name: codes.name,
    required: deps.required,

    async applySetting() {
      if (deps.required === null) return
      await pg.transaction(
        (tx) => tx`insert into private.second_factor_settings (id, required) values (true, ${deps.required})
                   on conflict (id) do update set required = excluded.required`,
      )
    },

    async pendingFor(accessToken) {
      return pendingFromClaims(await deps.readClaims(accessToken))
    },

    async send(who) {
      const need = await needs(who)
      if (!need.needed) return { ok: false, reason: 'not_needed' }
      const to = deps.demoSmsTo ?? need.phone
      if (!to && codes.needsPhone) return { ok: false, reason: 'no_phone' }

      // Count the send before it goes out, under a per-colleague lock, so parallel requests cannot all slip past the limit.
      const now = clock.now()
      const expiresAt = new Date(now.getTime() + CODE_TTL_MS)
      const claimed = await pg.transaction(async (tx): Promise<{ wait: number } | { id: string; earlier: string[] }> => {
        await tx`select pg_advisory_xact_lock(hashtext('second_factor:' || ${who.userId}::text))`
        const sent = await tx<{ sent_at: Date }[]>`
          select sent_at from private.second_factor_codes
          where user_id = ${who.userId} and sent_at > ${new Date(now.getTime() - limits.windowMs)} and request_id is distinct from 'demo'`
        const wait = sendWait(
          sent.map((r) => r.sent_at),
          now,
          limits,
        )
        if (wait > 0) return { wait }
        const earlier = await tx<{ request_id: string }[]>`
          select request_id from private.second_factor_codes
          where session_id = ${who.sessionId} and request_id is not null and verified_at is null and expires_at > ${now}`
        const [row] = await tx<{ id: string }[]>`
          insert into private.second_factor_codes (user_id, session_id, sent_to, sent_at, expires_at)
          values (${who.userId}, ${who.sessionId}, ${maskPhone(to)}, ${now}, ${expiresAt})
          returning id::text`
        return { id: row.id, earlier: earlier.map((r) => r.request_id) }
      })
      if ('wait' in claimed) return { ok: false, reason: 'too_many_sends', retryAfterMs: claimed.wait }

      // A provider may refuse a second code to the same number while the first is still open.
      for (const requestId of claimed.earlier) await codes.cancel(requestId).catch(() => {})
      let started: { requestId: string; devCode?: string }
      try {
        started = await codes.start(to)
      } catch (error) {
        deps.onError?.(error)
        return { ok: false, reason: 'send_failed' }
      }
      await pg.transaction((tx) => tx`update private.second_factor_codes set request_id = ${started.requestId} where id = ${claimed.id}`)
      return { ok: true, sentTo: maskPhone(to), expiresAt, devCode: started.devCode ?? null }
    },

    async verify({ userId, sessionId, code }) {
      const now = clock.now()
      // Count the attempt before the provider checks it, so parallel guesses cannot exceed MAX_CHECKS.
      type Claimed = { decision: Exclude<CheckDecision, 'check'> } | { decision: 'check'; id: string; requestId: string; checks: number }
      const claimed = await pg.transaction(async (tx): Promise<Claimed> => {
        const [row] = await tx<{ id: string; request_id: string | null; expires_at: Date; checks: number; verified_at: Date | null }[]>`
          select id::text, request_id, expires_at, checks, verified_at from private.second_factor_codes
          where user_id = ${userId} and session_id = ${sessionId}
          order by sent_at desc, id desc limit 1 for update`
        const state = row ? { requestId: row.request_id, expiresAt: row.expires_at, checks: row.checks, verifiedAt: row.verified_at } : null
        const decision = checkDecision(state, now)
        if (decision !== 'check') return { decision }
        await tx`update private.second_factor_codes set checks = checks + 1 where id = ${row.id}`
        return { decision, id: row.id, requestId: row.request_id!, checks: row.checks + 1 }
      })
      if (claimed.decision === 'already_verified') return { ok: true }
      if (claimed.decision !== 'check') return { ok: false, reason: claimed.decision }

      const typed = normalizeCode(code)
      const answer = typed ? await codes.check(claimed.requestId, typed) : 'wrong'
      if (answer === 'expired') return { ok: false, reason: 'expired' }
      if (answer === 'wrong') {
        const attemptsLeft = MAX_CHECKS - claimed.checks
        return attemptsLeft > 0 ? { ok: false, reason: 'wrong_code', attemptsLeft } : { ok: false, reason: 'too_many_attempts' }
      }
      await pg.transaction((tx) => tx`update private.second_factor_codes set verified_at = ${clock.now()} where id = ${claimed.id}`)
      return { ok: true }
    },

    async skipForDemo(who) {
      if (!deps.demoSignIn) return { ok: false, reason: 'not_demo' }
      const need = await needs(who)
      if (!need.needed) return { ok: false, reason: 'not_needed' }
      const now = clock.now()
      const done = await pg.transaction(async (tx) => {
        const [user] = await tx<{ email: string | null }[]>`select email from auth.users where id = ${who.userId}`
        if (!isDemoAccount(user?.email)) return false
        // Verified at once, as if the code had been typed. No SMS went out, so it does not count towards the send limit.
        await tx`insert into private.second_factor_codes (user_id, session_id, request_id, sent_at, expires_at, verified_at)
                 values (${who.userId}, ${who.sessionId}, 'demo', ${now}, ${now}, ${now})`
        return true
      })
      return done ? { ok: true } : { ok: false, reason: 'not_demo' }
    },
  }
}

/**
 * The code sender and setting from the environment. STAFF_2FA=on makes
 * colleagues type a code after their password, STAFF_2FA=off turns that off;
 * unset leaves the database's setting alone, so a deployment without the
 * flag (a Vercel preview on the same database) cannot switch production's
 * 2FA off. A fresh database starts off. Codes go through Vonage Verify when smsFromEnv
 * allows real SMS (keys, plus DEMO_SMS_TO or VONAGE_REAL_RECIPIENTS=true),
 * otherwise through the fake, whose code is FAKE_CODE.
 */
export function secondFactorFromEnv(env: NodeJS.ProcessEnv = process.env, log: (line: string) => void = console.log) {
  const { demoSmsTo, vonage } = smsFromEnv(env)
  const codes = vonage
    ? vonageVerify({ apiKey: vonage.apiKey, apiSecret: vonage.apiSecret, brand: env.VONAGE_VERIFY_BRAND || 'Arbio' })
    : fakeCodes({ log: (line) => log(`second factor (fake): ${line}`) })
  return { codes, demoSmsTo, required: env.STAFF_2FA === 'on' ? true : env.STAFF_2FA === 'off' ? false : null, demoSignIn: env.DEMO_SIGN_IN !== 'off' }
}
