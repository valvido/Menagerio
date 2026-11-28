import { describe, expect, it } from 'vitest'
import { adminDeskOf, mayDecideLearnedRules, mayTalkToGuests, teamLabel, TEAMS } from '../index.ts'

describe('admin desks', () => {
  it.each([
    ['Guest Communication works the Needs you queue', TEAMS.guestCommunication, 'guest_communication'],
    ['Guest Experience sees the cases handed to it', TEAMS.guestExperience, 'guest_experience'],
    ['Central Ops decides moves', TEAMS.centralOps, 'central_ops'],
    ['Property Management is not an admin', TEAMS.propertyManagementBerlin, null],
    ['a cleaning partner is not an admin', 'CleanCrew Berlin', null],
    ['no team is not an admin', null, null],
  ])('%s', (_, team, desk) => {
    expect(adminDeskOf(team)).toBe(desk)
  })

  it.each([
    ['Guest Communication', 'guest_communication', true],
    ['Guest Experience', 'guest_experience', false],
    ['Central Ops', 'central_ops', false],
    ['no desk', null, false],
  ] as const)('%s may decide learned rules and talk to guests: %s', (_, desk, may) => {
    expect({ rules: mayDecideLearnedRules(desk), talk: mayTalkToGuests(desk) }).toEqual({ rules: may, talk: may })
  })

  it('names teams the way people say them, and keeps outside companies as they are', () => {
    expect([teamLabel(TEAMS.propertyManagementBerlin), teamLabel('CleanCrew Berlin')]).toEqual([
      'Property Management Berlin',
      'CleanCrew Berlin',
    ])
  })
})
