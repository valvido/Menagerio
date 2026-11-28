import { describe, expect, it } from 'vitest'
import { afterSignIn, guard, guestSignInError, homeFor, secondFactorPending, sessionFromAccessToken, signsInWithEmail, staffCodeError, type Role, type Session } from '../claims.ts'

// A token as Supabase issues it; only the payload matters here, the server checks signatures.
const base64url = (json: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const token = (payload: object) => ['eyJhbGciOiJFUzI1NiJ9', base64url(JSON.stringify(payload)), 'signature'].join('.')

const GUEST: Session = { role: 'guest', userId: 'u1', reservationId: 'rsv-198d6c3f0eda' }
const AYLIN: Session = { role: 'admin', userId: 'u2', personId: 'p1', teamId: 't1', email: 'aylin.demir@arbio.example' }
const SOPHIE: Session = { role: 'management', userId: 'u3', personId: 'p2', teamId: 't2', email: null }
const FELIX: Session = { role: 'central_ops', userId: 'u10', personId: 'p3', teamId: 't3', email: 'felix.brandt@arbio.example' }
const NADIA: Session = { role: 'finops', userId: 'u11', personId: 'p4', teamId: 't4', email: null }
const WEISS: Session = { role: 'owner', userId: 'u12', personId: 'o1', email: 'kontakt@lindenhof-grundbesitz.example' }

describe('reading the session from the access token', () => {
  it.each([
    [
      'a guest after the booking check',
      { sub: 'u1', is_anonymous: true, app_metadata: { role: 'guest', reservation_id: 'rsv-198d6c3f0eda' } },
      GUEST,
    ],
    [
      'a colleague in Guest Communication',
      { sub: 'u2', email: 'aylin.demir@arbio.example', app_metadata: { role: 'admin', person_id: 'p1', team_id: 't1' } },
      AYLIN,
    ],
    [
      'a colleague in Property Management',
      { sub: 'u3', app_metadata: { role: 'management', person_id: 'p2', team_id: 't2' } },
      SOPHIE,
    ],
    ['an anonymous session before the booking check', { sub: 'u4', is_anonymous: true, app_metadata: { provider: 'anonymous' } }, { role: null, userId: 'u4' }],
    ['a guest without a reservation', { sub: 'u5', app_metadata: { role: 'guest' } }, { role: null, userId: 'u5' }],
    ['staff without a team', { sub: 'u6', app_metadata: { role: 'admin', person_id: 'p1' } }, { role: null, userId: 'u6' }],
    [
      'a colleague in Central Ops',
      { sub: 'u10', email: 'felix.brandt@arbio.example', app_metadata: { role: 'central_ops', person_id: 'p3', team_id: 't3' } },
      FELIX,
    ],
    ['a colleague in FinOps', { sub: 'u11', app_metadata: { role: 'finops', person_id: 'p4', team_id: 't4' } }, NADIA],
    [
      'a flat\'s owner, who has no team',
      { sub: 'u12', email: 'kontakt@lindenhof-grundbesitz.example', app_metadata: { role: 'owner', person_id: 'o1' } },
      WEISS,
    ],
    ['an owner without a person', { sub: 'u7', app_metadata: { role: 'owner' } }, { role: null, userId: 'u7' }],
    ['Central Ops without a team', { sub: 'u13', app_metadata: { role: 'central_ops', person_id: 'p3' } }, { role: null, userId: 'u13' }],
    ['a role nobody uses', { sub: 'u14', app_metadata: { role: 'superuser', person_id: 'p', team_id: 't' } }, { role: null, userId: 'u14' }],
    ['a role only in user_metadata', { sub: 'u8', user_metadata: { role: 'admin', person_id: 'p', team_id: 't' } }, { role: null, userId: 'u8' }],
  ])('%s', (_, payload, expected) => {
    expect(sessionFromAccessToken(token(payload))).toEqual(expected)
  })

  it('names with letters outside ASCII survive decoding', () => {
    const payload = { sub: 'u9', email: 'jürgen.şahin@arbio.example', app_metadata: { role: 'admin', person_id: 'p', team_id: 't' } }
    expect(sessionFromAccessToken(token(payload))).toMatchObject({ email: 'jürgen.şahin@arbio.example' })
  })

  it('a token that is not a token means no role', () => {
    expect([sessionFromAccessToken('garbage'), sessionFromAccessToken('a.%%%.c')]).toEqual([
      { role: null, userId: '' },
      { role: null, userId: '' },
    ])
  })
})

describe('who may open which app', () => {
  it.each([
    ['nobody signed in is sent to sign in, and comes back after', null, 'guest', '/stay/chat', { redirect: '/login', from: '/stay/chat' }],
    ['an anonymous session is sent to sign in', { role: null, userId: 'u' } as Session, 'guest', '/stay', { redirect: '/login', from: '/stay' }],
    ['a guest opens their stay', GUEST, 'guest', '/stay', { allow: true }],
    ['a guest cannot open the admin dashboard', GUEST, 'admin', '/admin', { redirect: '/stay' }],
    ['admin opens the admin dashboard', AYLIN, 'admin', '/admin/cases', { allow: true }],
    ['admin is sent from the management app to the admin dashboard', AYLIN, 'management', '/management', { redirect: '/admin' }],
    ['management cannot open a guest stay', SOPHIE, 'guest', '/stay', { redirect: '/management' }],
    ['Central Ops opens the calendar', FELIX, 'central_ops', '/central-ops', { allow: true }],
    ['Central Ops cannot open the FinOps desk', FELIX, 'finops', '/finops', { redirect: '/central-ops' }],
    ['FinOps cannot open the admin dashboard', NADIA, 'admin', '/admin', { redirect: '/finops' }],
    ['an owner opens their app', WEISS, 'owner', '/owner', { allow: true }],
    ['an owner cannot open the management app', WEISS, 'management', '/management/decisions', { redirect: '/owner' }],
    ['management cannot open the owner app', SOPHIE, 'owner', '/owner', { redirect: '/management' }],
  ] as const)('%s', (_, session, role, path, expected) => {
    expect(guard(session, role, path)).toEqual(expected)
  })

  it.each([
    ['home when nothing was asked for', 'admin', undefined, '/admin'],
    ['back to the page asked for in their own app', 'admin', '/admin/cases/C-2040', '/admin/cases/C-2040'],
    ['home when the page asked for is another role’s', 'guest', '/admin/cases', '/stay'],
    ['home when the page only starts with the same letters', 'admin', '/administrator', '/admin'],
    ['an owner back to the consent they were asked for', 'owner', '/owner/consent/J-1', '/owner/consent/J-1'],
    ['FinOps home when the page is Central Ops\'s', 'finops', '/central-ops', '/finops'],
  ] as const)('after signing in: %s', (_, role, from, expected) => {
    expect(afterSignIn(role, from)).toBe(expected)
  })

  it('every role has its own home', () => {
    const roles: Role[] = ['guest', 'admin', 'management', 'central_ops', 'finops', 'owner']
    expect(Object.fromEntries(roles.map((role) => [role, homeFor(role)]))).toEqual({
      guest: '/stay',
      admin: '/admin',
      management: '/management',
      central_ops: '/central-ops',
      finops: '/finops',
      owner: '/owner',
    })
  })

  it('colleagues and owners sign in with email and password, guests and no role do not', () => {
    const roles = ['guest', 'admin', 'management', 'central_ops', 'finops', 'owner', null] as const
    expect(roles.filter(signsInWithEmail)).toEqual(['admin', 'management', 'central_ops', 'finops', 'owner'])
  })
})

describe('what a guest is told when the booking check fails', () => {
  it.each([
    [404, 'not_found'],
    [400, 'not_found'],
    [429, 'too_many_attempts'],
    [401, 'failed'],
    [500, 'failed'],
  ])('%i', (status, expected) => {
    expect(guestSignInError(status)).toBe(expected)
  })
})

describe('a colleague waiting for their SMS code', () => {
  const pending = token({ sub: 'u2', email: 'aylin.demir@arbio.example', app_metadata: { second_factor: 'pending', provider: 'email' } })

  it('has no role yet, so no page of the app opens', () => {
    expect({ session: sessionFromAccessToken(pending), pending: secondFactorPending(pending) }).toEqual({ session: { role: null, userId: 'u2' }, pending: true })
  })

  it.each([
    ['a colleague with their role', { sub: 'u2', app_metadata: { role: 'admin', person_id: 'p1', team_id: 't1' } }],
    ['an account without a role', { sub: 'u5', app_metadata: {} }],
  ])('%s is not waiting for a code', (_, payload) => {
    expect(secondFactorPending(token(payload))).toBe(false)
  })
})

describe('what a colleague is told when the code step fails', () => {
  it.each([
    [422, 'wrong_code', 'wrong_code'],
    [422, 'no_phone', 'no_phone'],
    [410, 'expired', 'expired'],
    [404, 'no_code', 'expired'],
    [429, 'too_many_attempts', 'too_many_attempts'],
    [429, 'too_many_sends', 'too_many_sends'],
    [401, 'invalid_session', 'failed'],
    [502, 'send_failed', 'failed'],
  ])('%i %s', (status, error, expected) => {
    expect(staffCodeError(status, error)).toBe(expected)
  })
})
