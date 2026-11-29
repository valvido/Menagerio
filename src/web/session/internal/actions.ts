import { guestSignInError, secondFactorPending, sessionFromAccessToken, signsInWithEmail, staffCodeError, type GuestSignInError, type StaffCodeError } from '../claims.ts'
import { supabase } from './client.ts'

export type GuestSignInResult = { ok: true } | { ok: false; error: GuestSignInError }

/** An anonymous session to prove the booking with: the current one if it is anonymous, else a new one. */
async function anonymousToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession()
  if (data.session?.user.is_anonymous) return data.session.access_token
  if (data.session) await supabase.auth.signOut({ scope: 'local' })
  const { data: created, error } = await supabase.auth.signInAnonymously()
  return error ? null : (created.session?.access_token ?? null)
}

async function askServer(accessToken: string, bookingCode: string, lastName: string) {
  return fetch('/api/session/guest', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ bookingCode, lastName }),
  })
}

/**
 * Signs a guest in with booking code and last name: opens an anonymous
 * session, has the server check the booking, then refreshes the session so
 * the token carries role guest and reservation_id. useSession() follows.
 */
export async function signInGuest(bookingCode: string, lastName: string): Promise<GuestSignInResult> {
  try {
    let token = await anonymousToken()
    if (!token) return { ok: false, error: 'failed' }
    let res = await askServer(token, bookingCode, lastName)
    if (res.status === 401) {
      // The saved anonymous session is gone on the server (expired, or the database was reset): start a new one.
      await supabase.auth.signOut({ scope: 'local' })
      token = await anonymousToken()
      if (!token) return { ok: false, error: 'failed' }
      res = await askServer(token, bookingCode, lastName)
    }
    if (!res.ok) return { ok: false, error: guestSignInError(res.status) }
    const { error } = await supabase.auth.refreshSession()
    return error ? { ok: false, error: 'failed' } : { ok: true }
  } catch {
    return { ok: false, error: 'failed' }
  }
}

export type HelpRequest = { requestId: string; problem: string; lastName?: string; bookingCode?: string; contact?: string }

export type HelpAnswer =
  | { status: 'signed_in' }
  | { status: 'handed_to_person'; caseId: string }
  | { status: 'not_found' | 'too_many_attempts' | 'refused' | 'failed' }

async function postHelp(accessToken: string, request: HelpRequest) {
  return fetch('/api/help', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(request),
  })
}

/**
 * The "Can't get in?" chat asks the server for help (POST /api/help) with an
 * anonymous session. When booking code and last name check out, the server
 * signs the guest in and this refreshes the session, so useSession() follows.
 */
export async function askForHelp(request: HelpRequest): Promise<HelpAnswer> {
  try {
    let token = await anonymousToken()
    if (!token) return { status: 'failed' }
    let res = await postHelp(token, request)
    if (res.status === 401) {
      await supabase.auth.signOut({ scope: 'local' })
      token = await anonymousToken()
      if (!token) return { status: 'failed' }
      res = await postHelp(token, request)
    }
    if (res.status === 404) return { status: 'not_found' }
    if (res.status === 429) return { status: 'too_many_attempts' }
    if (res.status === 409) return { status: 'refused' }
    if (!res.ok) return { status: 'failed' }
    const body = (await res.json()) as { status: string; caseId?: string }
    if (body.status === 'handed_to_person' && body.caseId) return { status: 'handed_to_person', caseId: body.caseId }
    if (body.status !== 'signed_in') return { status: 'failed' }
    const { error } = await supabase.auth.refreshSession()
    return error ? { status: 'failed' } : { status: 'signed_in' }
  } catch {
    return { status: 'failed' }
  }
}

export type StaffSignInError = 'invalid_credentials' | 'no_access' | 'no_phone' | 'too_many_sends' | 'failed'
export type CodeSent = { sentTo: string | null; devCode: string | null }
export type StaffSignInResult =
  | { ok: true }
  | { ok: false; error: StaffSignInError }
  /** The password was right and a code is on its way by SMS (STAFF_2FA): confirmStaffCode() next. */
  | { ok: false; error: 'code_sent'; sent: CodeSent }

/**
 * Signs a colleague (or a flat's owner) in with their email and password. An
 * account the access token hook gives no role (not in people, or not in a team
 * that uses Menagerio) is signed out again. When the server asks colleagues
 * for a second factor, it sends the code and answers 'code_sent'.
 */
export async function signInStaff(email: string, password: string): Promise<StaffSignInResult> {
  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (error) return { ok: false, error: error.status === 400 ? 'invalid_credentials' : 'failed' }
    const token = data.session.access_token
    if (secondFactorPending(token)) {
      const sent = await sendStaffCode()
      if (sent.ok) return { ok: false, error: 'code_sent', sent: sent.sent }
      await supabase.auth.signOut({ scope: 'local' })
      return { ok: false, error: sent.error === 'no_phone' || sent.error === 'too_many_sends' ? sent.error : 'failed' }
    }
    const role = sessionFromAccessToken(token).role
    if (!signsInWithEmail(role)) {
      await supabase.auth.signOut({ scope: 'local' })
      return { ok: false, error: 'no_access' }
    }
    return { ok: true }
  } catch {
    return { ok: false, error: 'failed' }
  }
}

export type DemoSignInError = 'invalid_credentials' | 'no_access' | 'not_demo' | 'failed'

/**
 * The Demo button: signs a seeded demo colleague in with the public demo
 * password. When the server asks for a second factor, it skips the code for
 * demo accounts (POST /api/session/second-factor/demo), so no SMS goes out.
 */
export async function signInDemoStaff(email: string, password: string): Promise<{ ok: true } | { ok: false; error: DemoSignInError }> {
  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) return { ok: false, error: error.status === 400 ? 'invalid_credentials' : 'failed' }
    let token = data.session.access_token
    if (secondFactorPending(token)) {
      const res = await postCode('demo')
      if (!res?.ok) {
        await supabase.auth.signOut({ scope: 'local' })
        return { ok: false, error: res?.status === 403 ? 'not_demo' : 'failed' }
      }
      const refreshed = await supabase.auth.refreshSession()
      if (refreshed.error || !refreshed.data.session) return { ok: false, error: 'failed' }
      token = refreshed.data.session.access_token
    }
    if (!signsInWithEmail(sessionFromAccessToken(token).role)) {
      await supabase.auth.signOut({ scope: 'local' })
      return { ok: false, error: 'no_access' }
    }
    return { ok: true }
  } catch {
    return { ok: false, error: 'failed' }
  }
}

async function postCode(path: 'send' | 'verify' | 'demo', body?: { code: string }) {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return null
  return fetch(`/api/session/second-factor/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(body ?? {}),
  })
}

/** Sends (again) the SMS code for the password session waiting for it. */
export async function sendStaffCode(): Promise<{ ok: true; sent: CodeSent } | { ok: false; error: StaffCodeError }> {
  try {
    const res = await postCode('send')
    if (!res) return { ok: false, error: 'failed' }
    const body = (await res.json().catch(() => ({}))) as { sentTo?: string | null; devCode?: string | null; error?: string }
    if (!res.ok) return { ok: false, error: staffCodeError(res.status, body.error) }
    return { ok: true, sent: { sentTo: body.sentTo ?? null, devCode: body.devCode ?? null } }
  } catch {
    return { ok: false, error: 'failed' }
  }
}

/**
 * Checks the SMS code; when it is right, refreshes the session so the token
 * carries the colleague's role, and useSession() follows.
 */
export async function confirmStaffCode(code: string): Promise<{ ok: true } | { ok: false; error: StaffCodeError; attemptsLeft?: number }> {
  try {
    const res = await postCode('verify', { code })
    if (!res) return { ok: false, error: 'failed' }
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string; attemptsLeft?: number }
      return { ok: false, error: staffCodeError(res.status, body.error), attemptsLeft: body.attemptsLeft }
    }
    const { error } = await supabase.auth.refreshSession()
    return error ? { ok: false, error: 'failed' } : { ok: true }
  } catch {
    return { ok: false, error: 'failed' }
  }
}

/** Signs out on this device. A guest can sign in again with booking code and last name. */
export async function signOut(): Promise<void> {
  await supabase.auth.signOut({ scope: 'local' })
}
