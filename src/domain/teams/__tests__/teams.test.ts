import { describe, expect, it } from 'vitest'
import { adminDeskOf, mayDecideLearnedRules, mayEditAgentVoice, mayTalkToGuests, teamLabel, TEAMS } from '../index.ts'

describe('admin desks', () => {
  it.each([
    ['Guest Communication works the Needs you queue', TEAMS.guestCommunication, 'guest_communication'],
    ['Guest Experience sees the cases handed to it', TEAMS.guestExperience, 'guest_experience'],
    ['Central Ops has its own app, not an admin desk', TEAMS.centralOps, null],
    ['Property Management is not an admin', TEAMS.propertyManagementBerlin, null],
    ['a cleaning partner is not an admin', 'CleanCrew Berlin', null],
    ['no team is not an admin', null, null],
  ])('%s', (_, team, desk) => {
    expect(adminDeskOf(team)).toBe(desk)
  })

  it.each([
    ['Guest Communication', 'guest_communication', true],
    ['Guest Experience', 'guest_experience', false],
    ['no desk', null, false],
  ] as const)('%s may decide learned rules, write the agent voice and talk to guests: %s', (_, desk, may) => {
    expect({ rules: mayDecideLearnedRules(desk), voice: mayEditAgentVoice(desk), talk: mayTalkToGuests(desk) }).toEqual({
      rules: may,
      voice: may,
      talk: may,
    })
  })

  it('names teams the way people say them, and keeps outside companies as they are', () => {
    expect([teamLabel(TEAMS.propertyManagementBerlin), teamLabel('CleanCrew Berlin')]).toEqual([
      'Property Management Berlin',
      'CleanCrew Berlin',
    ])
  })
})
