import { describe, expect, it } from 'vitest'
import { actorFromClaims } from '../index.ts'

const AYLIN = '919ae209cf23eb045146fd17'
const GUEST_COMM = '6213096e4461829f8814e3d4'
const SOPHIE = 'ee1603d1d91df0af67ac0065'
const PM_BERLIN = '9b16942684b928b98f33f5f4'

describe('who sends an event, from the token claims', () => {
  it.each([
    [
      'a checked guest speaks for their reservation',
      { is_anonymous: true, app_metadata: { role: 'guest', reservation_id: 'rsv-3eeb36b503f1' } },
      { kind: 'guest', reservationId: 'rsv-3eeb36b503f1' },
    ],
    [
      'Guest Communication is an admin colleague with person and team',
      { is_anonymous: false, app_metadata: { role: 'admin', person_id: AYLIN, team_id: GUEST_COMM } },
      { kind: 'colleague', personId: AYLIN, teamId: GUEST_COMM, role: 'admin' },
    ],
    [
      'Property Management is a management colleague',
      { app_metadata: { role: 'management', person_id: SOPHIE, team_id: PM_BERLIN } },
      { kind: 'colleague', personId: SOPHIE, teamId: PM_BERLIN, role: 'management' },
    ],
  ])('%s', (_, claims, expected) => {
    expect(actorFromClaims(claims)).toEqual(expected)
  })

  it.each([
    ['an anonymous session before the guest check', { is_anonymous: true, app_metadata: {} }],
    ['no app_metadata at all', {}],
    ['a guest role on an account that is not anonymous', { is_anonymous: false, app_metadata: { role: 'guest', reservation_id: 'rsv-3eeb36b503f1' } }],
    ['a guest without a reservation', { is_anonymous: true, app_metadata: { role: 'guest' } }],
    ['a guest with a malformed reservation', { is_anonymous: true, app_metadata: { role: 'guest', reservation_id: "rsv-1' or 1=1" } }],
    ['a colleague without a team', { app_metadata: { role: 'admin', person_id: AYLIN } }],
    ['a colleague without a person', { app_metadata: { role: 'management', team_id: PM_BERLIN } }],
    ['a role we do not know', { app_metadata: { role: 'owner', person_id: AYLIN, team_id: GUEST_COMM } }],
  ])('%s is nobody', (_, claims) => {
    expect(actorFromClaims(claims)).toBeNull()
  })
})
