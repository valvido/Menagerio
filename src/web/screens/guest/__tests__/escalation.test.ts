import { describe, expect, it } from 'vitest'
import type { MessageRow } from '../chat.ts'
import { suggestPerson, type EscalationEvent } from '../escalation.ts'

let minute = 0
const at = () => new Date(Date.UTC(2026, 10, 28, 19, 0 + minute++)).toISOString()
const guest = (body: string): MessageRow => ({ id: `m${minute}`, author_kind: 'guest', author_name: null, body, created_at: at(), visibility: 'guest' })
const agent = (body: string): MessageRow => ({ id: `m${minute}`, author_kind: 'agent', author_name: null, body, created_at: at(), visibility: 'guest' })
const colleague = (body: string): MessageRow => ({ id: `m${minute}`, author_kind: 'colleague', author_name: 'Aylin', body, created_at: at(), visibility: 'guest' })
const line = (kind: string, guest_line: string | null = 'Something happened'): EscalationEvent => ({ kind, guest_line, occurred_at: at(), visibility: 'guest' })
/** A conversation in the order it happened: messages and guest-visible events. */
const talk = (...items: (MessageRow | EscalationEvent)[]) =>
  suggestPerson(
    items.filter((i): i is MessageRow => 'body' in i),
    items.filter((i): i is EscalationEvent => 'kind' in i),
  )

describe('talk to a person', () => {
  it.each([
    ['hidden while the agent gets somewhere', () => suggestPerson([guest('The heating is off'), agent('Is it cold in every room?'), guest('Every room')], []), null],
    ['the guest asks for a person', () => suggestPerson([guest('Can I talk to a real person please')], []), 'asked'],
    ['the guest asks for a person in German', () => suggestPerson([guest('Ich möchte mit einem Mitarbeiter sprechen')], []), 'asked'],
    ['the guest sounds upset', () => suggestPerson([guest('This is ridiculous, still no heating')], []), 'upset'],
    ['the guest shouts', () => suggestPerson([guest('THE DOOR STILL DOES NOT OPEN')], []), 'upset'],
    ['the guest uses exclamation marks', () => suggestPerson([guest('Hello?!!')], []), 'upset'],
    [
      'an action failed twice',
      () => talk(guest('The door does not open'), line('backup_key_refused'), line('stay_change_refused')),
      'action_failed',
    ],
    [
      'the agent did not understand twice',
      () => suggestPerson([guest('blub'), agent('Sorry, I didn’t understand that.'), guest('blab'), agent('I’m not sure what you mean, could you rephrase it?')], []),
      'not_understood',
    ],
    [
      'the agent says the same thing twice',
      () => suggestPerson([guest('Hi'), agent('Which radiator is cold?'), guest('Hm'), agent('Which radiator is cold?')], []),
      'agent_repeats',
    ],
    [
      'the guest says the same thing twice',
      () => suggestPerson([guest('The shower has no hot water'), agent('Let me check.'), guest('the shower has no hot water!')], []),
      'guest_repeats',
    ],
    ['a short answer said twice is not repeating oneself', () => suggestPerson([guest('yes'), agent('Shall I book it?'), guest('yes')], []), null],
    [
      'three guest turns and nothing moved',
      () => suggestPerson([guest('The wifi is slow'), agent('Did you restart the router?'), guest('No how'), agent('It is in the hall.'), guest('Found it, still slow')], []),
      'no_progress',
    ],
    [
      'three guest turns with a step that moved the case in between is fine',
      () => talk(guest('The wifi is slow'), agent('Did you restart the router?'), guest('No how'), line('job_opened', 'A technician checks the wifi'), guest('Thanks'), guest('When?')),
      null,
    ],
    [
      'a failure does not count as moving the case',
      () => talk(guest('The door does not open'), line('backup_key_refused'), guest('Help'), guest('Still outside')),
      'no_progress',
    ],
    ['once a colleague writes, a person is there already', () => suggestPerson([guest('I want a person'), colleague('Hi, Aylin here.')], []), null],
  ])('%s', (_, decide, expected) => {
    expect(decide()).toBe(expected)
  })

  it('only the conversation since it started counts', () => {
    const before = [guest('I want a person'), guest('This is ridiculous')]
    const since = at()
    expect({ all: suggestPerson([...before, guest('Hi')], []), since: suggestPerson([...before, guest('Hi')], [], since) }).toEqual({ all: 'asked', since: null })
  })
})
