import { describe, expect, it } from 'vitest'
import { actorFromClaims } from '../index.ts'

const AYLIN = '919ae209cf23eb045146fd17'
const GUEST_COMM = '6213096e4461829f8814e3d4'
const SOPHIE = 'ee1603d1d91df0af67ac0065'
const PM_BERLIN = '9b16942684b928b98f33f5f4'
const FELIX = '1a6b3d2f9e8c7b6a5d4e3f21'
const CENTRAL_OPS = 'd615bfffe2e77d0a4438ee2d'
const NADIA = '2b7c4e3a0f9d8c7b6e5f4a32'
const FINOPS = 'b21db76907404416e650f22c'
const LINDENHOF_OWNER = '7744564f62565b04b93a2314'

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
    [
      'Central Ops is a central_ops colleague',
      { app_metadata: { role: 'central_ops', person_id: FELIX, team_id: CENTRAL_OPS } },
      { kind: 'colleague', personId: FELIX, teamId: CENTRAL_OPS, role: 'central_ops' },
    ],
    [
      'FinOps is a finops colleague',
      { app_metadata: { role: 'finops', person_id: NADIA, team_id: FINOPS } },
      { kind: 'colleague', personId: NADIA, teamId: FINOPS, role: 'finops' },
    ],
    [
      'a flat\'s owner is the owner record, without a team',
      { is_anonymous: false, app_metadata: { role: 'owner', person_id: LINDENHOF_OWNER } },
      { kind: 'owner', personId: LINDENHOF_OWNER },
    ],
    [
      'an owner\'s token never carries a team into the actor',
      { app_metadata: { role: 'owner', person_id: LINDENHOF_OWNER, team_id: PM_BERLIN } },
      { kind: 'owner', personId: LINDENHOF_OWNER },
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
    ['a role we do not know', { app_metadata: { role: 'superuser', person_id: AYLIN, team_id: GUEST_COMM } }],
    ['an owner without a person', { app_metadata: { role: 'owner' } }],
    ['an owner with a malformed person id', { app_metadata: { role: 'owner', person_id: "7744' or 1=1" } }],
    ['an anonymous session claiming to be an owner', { is_anonymous: true, app_metadata: { role: 'owner', person_id: LINDENHOF_OWNER } }],
    ['FinOps without a team', { app_metadata: { role: 'finops', person_id: NADIA } }],
  ])('%s is nobody', (_, claims) => {
    expect(actorFromClaims(claims)).toBeNull()
  })
})
