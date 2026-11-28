import { describe, expect, it } from 'vitest'
import { instructionsFor, type AgentContext } from '../index.ts'

const context = (voice: string | null | undefined): AgentContext => ({
  now: '2026-11-28T10:00:00Z',
  trigger: { kind: 'guest_message', text: 'The heating is off', channel: 'chat' },
  mode: 'reply',
  stay: null,
  case: null,
  jobs: [],
  messages: [],
  nearby: [],
  rules: [],
  partners: [],
  ...(voice === undefined ? {} : { voice }),
})

describe("the agent's voice from the Playbook", () => {
  it('reaches the model as instructions, once, and leaves the facts it decides on unchanged', () => {
    const voice = 'Never apologise. No em dashes. Answer in one sentence.'
    const { system, context: facts } = instructionsFor(context(voice))
    const { system: base } = instructionsFor(context(null))
    expect({
      voiceInInstructions: system.includes(voice),
      keepsArbioInstructions: system.startsWith(base),
      voiceInFacts: JSON.stringify(facts).includes(voice),
      facts,
    }).toEqual({ voiceInInstructions: true, keepsArbioInstructions: true, voiceInFacts: false, facts: context(undefined) })
  })

  it.each([
    ['no voice written', null],
    ['an older context without a voice', undefined],
    ['a voice of only spaces', '  \n '],
  ])('%s: the agent writes by Arbio’s instructions alone', (_, voice) => {
    expect(instructionsFor(context(voice)).system).toBe(instructionsFor(context(null)).system)
  })
})
