// Pure decisions about who is signed in and where they belong. No React, no I/O.

export type Role = 'guest' | 'admin' | 'management' | 'central_ops' | 'finops' | 'owner'

/** Roles of Arbio colleagues, who sign in with their work email; each comes from their team. */
export type ColleagueRole = 'admin' | 'management' | 'central_ops' | 'finops'
const COLLEAGUE_ROLES: readonly unknown[] = ['admin', 'management', 'central_ops', 'finops'] satisfies ColleagueRole[]

/**
 * Who is signed in, read from the access token's claims, which the access
 * token hook fills: staff get role, person_id and team_id from their team in
 * people; an owner gets role and person_id from their Owner record in people;
 * guests get role and reservation_id once the server has checked their
 * booking code and last name.
 */
export type Session =
  | { role: 'guest'; userId: string; reservationId: string }
  | { role: ColleagueRole; userId: string; personId: string; teamId: string; email: string | null }
  /** A flat's owner; personId is their Owner record in people. They have no team. */
  | { role: 'owner'; userId: string; personId: string; email: string | null }
  /** Signed in without a role: an anonymous session before the guest check, or an account not in people. */
  | { role: null; userId: string }

type Claims = {
  sub?: string
  email?: string
  app_metadata?: { role?: unknown; person_id?: unknown; team_id?: unknown; reservation_id?: unknown }
}

const text = (value: unknown) => (typeof value === 'string' && value ? value : null)

function decodePayload(accessToken: string): Claims {
  const part = accessToken.split('.')[1]
  if (!part) return {}
  try {
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=')
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
    return JSON.parse(new TextDecoder().decode(bytes)) as Claims
  } catch {
    return {}
  }
}

/** The session an access token stands for. Missing or half-filled claims mean no role. */
export function sessionFromAccessToken(accessToken: string): Session {
  const claims = decodePayload(accessToken)
  const userId = claims.sub ?? ''
  const meta = claims.app_metadata ?? {}
  const role = meta.role
  if (role === 'guest') {
    const reservationId = text(meta.reservation_id)
    if (reservationId) return { role, userId, reservationId }
  }
  if (isColleagueRole(role)) {
    const personId = text(meta.person_id)
    const teamId = text(meta.team_id)
    if (personId && teamId) return { role, userId, personId, teamId, email: claims.email ?? null }
  }
  if (role === 'owner') {
    const personId = text(meta.person_id)
    if (personId) return { role, userId, personId, email: claims.email ?? null }
  }
  return { role: null, userId }
}

/** Whether a role is one an Arbio colleague signs in with (not a guest, not an owner). */
export function isColleagueRole(role: unknown): role is ColleagueRole {
  return COLLEAGUE_ROLES.includes(role)
}

/** Who signs in with email and password: colleagues and owners. */
export function signsInWithEmail(role: Role | null): boolean {
  return role !== null && role !== 'guest'
}

const HOMES: Record<Role, string> = {
  guest: '/stay',
  admin: '/admin',
  management: '/management',
  central_ops: '/central-ops',
  finops: '/finops',
  owner: '/owner',
}

/** Each role's home: guest /stay, admin /admin, management /management, central_ops /central-ops, finops /finops, owner /owner. */
export function homeFor(role: Role): string {
  return HOMES[role]
}

const within = (path: string, home: string) => path === home || path.startsWith(`${home}/`)

/**
 * What a page that needs `role` does with the current session: show itself,
 * send someone without a role to /login (remembering where they wanted to go),
 * or send someone with another role to their own home.
 */
export function guard(
  session: Session | null,
  role: Role,
  path: string,
): { allow: true } | { redirect: string; from?: string } {
  if (!session || session.role === null) return { redirect: '/login', from: path }
  if (session.role !== role) return { redirect: homeFor(session.role) }
  return { allow: true }
}

/** Where to go after signing in: back to the page asked for, if it is in this role's app, otherwise home. */
export function afterSignIn(role: Role, from: string | null | undefined): string {
  const home = homeFor(role)
  return from && within(from, home) ? from : home
}

export type GuestSignInError = 'not_found' | 'too_many_attempts' | 'failed'

/** The server's answer to POST /api/session/guest, as what the guest is told. */
export function guestSignInError(status: number): GuestSignInError {
  if (status === 404 || status === 400) return 'not_found'
  if (status === 429) return 'too_many_attempts'
  return 'failed'
}

/**
 * Whether a colleague's password session still waits for its SMS code: the
 * access token hook then gives it no role, only app_metadata.second_factor
 * 'pending' (STAFF_2FA=on on the server).
 */
export function secondFactorPending(accessToken: string): boolean {
  const meta = decodePayload(accessToken).app_metadata as { second_factor?: unknown } | undefined
  return meta?.second_factor === 'pending'
}

export type StaffCodeError = 'wrong_code' | 'expired' | 'too_many_attempts' | 'too_many_sends' | 'no_phone' | 'failed'

/** The server's answer to POST /api/session/second-factor/send or /verify, as what the colleague is told. */
export function staffCodeError(status: number, error?: unknown): StaffCodeError {
  if (status === 422) return error === 'no_phone' ? 'no_phone' : 'wrong_code'
  // No code for this session (a failed send) or it ran out: a new one is needed either way.
  if (status === 404 || status === 410) return 'expired'
  if (status === 429) return error === 'too_many_sends' ? 'too_many_sends' : 'too_many_attempts'
  return 'failed'
}
