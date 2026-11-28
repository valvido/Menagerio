import { describe, expect, it } from 'vitest'
import { emptyWorkflow, firstStep, levelFor, modelStepGivenUpAt, next, outcomesOf, toolsFor, type Next } from '../index.ts'
import { edited, lockout } from './fixtures.ts'

const to = (result: Next) => (result.kind === 'step' ? result.step.id : result)

describe('next', () => {
  it.each([
    ['unlock worked: the case is resolved', 'unlock', 'worked', 'resolve'],
    ['unlock failed: the key box code', 'unlock', 'failed', 'key_box'],
    ['unlock timed out: follows failed to the key box code', 'unlock', 'timed_out', 'key_box'],
    ['key box failed: the urgent job', 'key_box', 'failed', 'urgent_job'],
    ['the urgent job opened: hand to a person', 'urgent_job', 'worked', 'hand_over'],
  ] as const)('%s', (_, stepId, outcome, expected) => {
    expect(to(next(lockout(), stepId, outcome))).toBe(expected)
  })

  it('an end step ends the run, resolved or handed to a person', () => {
    expect([next(lockout(), 'resolve', 'worked'), next(lockout(), 'hand_over', 'worked')]).toEqual([
      { kind: 'end', end: 'resolved' },
      { kind: 'end', end: 'handed_to_person' },
    ])
  })

  it('an outcome with no edge has no path, so the case goes to a person', () => {
    const draft = edited(lockout(), { op: 'connect', from: 'key_box', outcome: 'failed', to: null })
    expect([next(draft, 'key_box', 'failed'), next(lockout(), 'urgent_job', 'failed')]).toEqual([{ kind: 'no_path' }, { kind: 'no_path' }])
  })

  it('throws for a step the workflow does not have', () => {
    expect(() => next(lockout(), 'nope', 'worked')).toThrow(/no step nope/)
  })

  it('the first step is the start, none in an empty workflow', () => {
    expect([firstStep(lockout())?.id, firstStep(emptyWorkflow())]).toEqual(['unlock', null])
  })
})

describe('what a step may use', () => {
  it('a step uses its type tools; an agent step only the tools chosen for it', () => {
    const workflow = edited(lockout(), { op: 'addStep', type: 'agent_decides', id: 'think', fields: { goal: 'x', tools: ['reply', 'webLookup'] } })
    const byId = (id: string) => workflow.steps.find((s) => s.id === id)!
    expect([toolsFor(byId('unlock')), toolsFor(byId('key_box')), toolsFor(byId('think'))]).toEqual([['unlockDoor'], ['giveBackupKey'], ['reply', 'webLookup']])
  })

  it('a step runs at its own level, or the workflow level', () => {
    const workflow = edited(lockout(), [
      { op: 'addStep', type: 'branch', id: 'night', fields: { condition: 'It is night' } },
      { op: 'setStep', stepId: 'night', level: 'fast' },
    ])
    const byId = (id: string) => workflow.steps.find((s) => s.id === id)!
    expect([levelFor(workflow, byId('night')), levelFor(workflow, byId('unlock'))]).toEqual(['fast', 'balanced'])
  })

  it('a wait for a time only ends worked; a wait for an event can time out', () => {
    const workflow = edited(lockout(), [
      { op: 'addStep', type: 'wait', id: 'pause', fields: { for: 'time', minutes: 5 } },
      { op: 'addStep', type: 'wait', id: 'reply', fields: { for: 'guest.said', minutes: 5 } },
    ])
    const byId = (id: string) => workflow.steps.find((s) => s.id === id)!
    expect([outcomesOf(byId('pause')), outcomesOf(byId('reply'))]).toEqual([['worked'], ['worked', 'timed_out']])
  })
})

describe('a step the model works whose decision never came back', () => {
  const parked = new Date('2026-11-28T22:00:00Z')
  it.each([
    ['a fast or balanced workflow gives up after 5 minutes', 30, '2026-11-28T22:05:00.000Z'],
    ['a workflow with a long time budget waits twice its budget', 600, '2026-11-28T22:20:00.000Z'],
  ])('%s', (_, budget, givenUp) => {
    expect(modelStepGivenUpAt(parked, budget).toISOString()).toBe(givenUp)
  })
})
