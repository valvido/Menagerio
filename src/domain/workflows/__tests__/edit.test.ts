import { describe, expect, it } from 'vitest'
import { applyEdit, emptyWorkflow, parseEdits, type Edit } from '../index.ts'
import { edited, lockout } from './fixtures.ts'

const refused = { ok: false, reason: expect.any(String) }

describe('applyEdit', () => {
  it('builds the lockout path step by step, the first step becoming the start', () => {
    const workflow = lockout()
    expect({ start: workflow.start, steps: workflow.steps.map((s) => ({ id: s.id, next: s.next })) }).toEqual({
      start: 'unlock',
      steps: [
        { id: 'unlock', next: { worked: 'resolve', failed: 'key_box' } },
        { id: 'key_box', next: { worked: 'resolve', failed: 'urgent_job' } },
        { id: 'urgent_job', next: { worked: 'hand_over' } },
        { id: 'hand_over', next: {} },
        { id: 'resolve', next: {} },
      ],
    })
  })

  it('a step added after an outcome goes between that outcome and the step it led to', () => {
    const workflow = edited(lockout(), {
      op: 'addStep',
      type: 'notify_on_call',
      id: 'night_phone',
      fields: { who: 'night_phone', message: 'Guest locked out' },
      after: { stepId: 'urgent_job', outcome: 'worked' },
    })
    const byId = Object.fromEntries(workflow.steps.map((s) => [s.id, s.next]))
    expect({ urgent_job: byId.urgent_job, night_phone: byId.night_phone }).toEqual({
      urgent_job: { worked: 'night_phone' },
      night_phone: { worked: 'hand_over' },
    })
  })

  it('names a new step after its type with the first free number, and titles it with the catalog label', () => {
    const workflow = edited(emptyWorkflow(), [
      { op: 'addStep', type: 'tell_guest' },
      { op: 'addStep', type: 'tell_guest', after: { stepId: 'tell_guest_1', outcome: 'worked' } },
    ])
    expect(workflow.steps.map((s) => [s.id, s.title])).toEqual([
      ['tell_guest_1', 'Tell the guest'],
      ['tell_guest_2', 'Tell the guest'],
    ])
  })

  it('removing a step removes every edge into it', () => {
    const workflow = edited(lockout(), { op: 'removeStep', stepId: 'resolve' })
    expect(workflow.steps.map((s) => [s.id, s.next])).toEqual([
      ['unlock', { failed: 'key_box' }],
      ['key_box', { failed: 'urgent_job' }],
      ['urgent_job', { worked: 'hand_over' }],
      ['hand_over', {}],
    ])
  })

  it('removing the first step makes the step it led to on worked the start', () => {
    const workflow = edited(lockout(), { op: 'removeStep', stepId: 'unlock' })
    expect(workflow.start).toBe('resolve')
  })

  it('removing an open_job step empties the update_job steps that changed its job', () => {
    const withUpdate = edited(lockout(), {
      op: 'addStep',
      type: 'update_job',
      id: 'raise',
      fields: { job: 'urgent_job', change: 'cancel' },
      after: { stepId: 'urgent_job', outcome: 'worked' },
    })
    const workflow = edited(withUpdate, { op: 'removeStep', stepId: 'urgent_job' })
    expect(workflow.steps.find((s) => s.id === 'raise')?.fields).toEqual({ change: 'cancel' })
  })

  it('connect with no target disconnects the outcome', () => {
    const workflow = edited(lockout(), { op: 'connect', from: 'unlock', outcome: 'failed', to: null })
    expect(workflow.steps[0].next).toEqual({ worked: 'resolve' })
  })

  it('sets and empties a field', () => {
    const set = edited(lockout(), { op: 'setField', stepId: 'unlock', field: 'door', value: 'house_door' })
    const emptied = edited(set, { op: 'setField', stepId: 'unlock', field: 'door', value: null })
    expect([set.steps[0].fields, emptied.steps[0].fields]).toEqual([{ door: 'house_door' }, {}])
  })

  it('sets the level, the time budget, the limits and the trigger of the workflow', () => {
    const workflow = edited(lockout(), [
      { op: 'setLevel', level: 'careful', timeBudgetSeconds: 90 },
      { op: 'setLimits', limits: { unlocksPerStay: 1 } },
      { op: 'setTrigger', trigger: { event: 'device.reported', topic: 'battery' } },
    ])
    expect({ level: workflow.level, budget: workflow.timeBudgetSeconds, limits: workflow.limits, trigger: workflow.trigger }).toEqual({
      level: 'careful',
      budget: 90,
      limits: { unlocksPerStay: 1, maxCompensationEur: 0, handToPersonAfterMinutes: 30 },
      trigger: { event: 'device.reported', topic: 'battery', condition: 'The guest cannot get into the apartment.' },
    })
  })

  it('a step gets its own level and asks a person at night; clearing the level falls back to the workflow', () => {
    const withAgent = edited(lockout(), {
      op: 'addStep',
      type: 'agent_decides',
      id: 'think',
      fields: { goal: 'Find the booking', tools: ['reply'] },
    })
    const workflow = edited(withAgent, [
      { op: 'setStep', stepId: 'think', level: 'careful', title: 'Find the booking' },
      { op: 'setStep', stepId: 'unlock', acts: 'asks_at_night' },
    ])
    const cleared = edited(workflow, { op: 'setStep', stepId: 'think', level: null })
    expect([workflow.steps.find((s) => s.id === 'think'), workflow.steps[0].acts, cleared.steps.find((s) => s.id === 'think')?.level]).toEqual([
      { id: 'think', type: 'agent_decides', title: 'Find the booking', fields: { goal: 'Find the booking', tools: ['reply'] }, next: {}, level: 'careful' },
      'asks_at_night',
      undefined,
    ])
  })

  const cases: [string, Edit][] = [
    ['a step that does not exist', { op: 'removeStep', stepId: 'nope' }],
    ['a second step with the same id', { op: 'addStep', type: 'tell_guest', id: 'unlock' }],
    ['a step id with spaces', { op: 'addStep', type: 'tell_guest', id: 'say hello' }],
    ['a step type that does not exist', { op: 'addStep', type: 'call_police' as never }],
    ['adding after an outcome the step does not have', { op: 'addStep', type: 'tell_guest', after: { stepId: 'urgent_job', outcome: 'failed' } }],
    ['an edge from a step to itself', { op: 'connect', from: 'unlock', outcome: 'failed', to: 'unlock' }],
    ['an edge to a missing step', { op: 'connect', from: 'unlock', outcome: 'failed', to: 'nope' }],
    ['an outcome the step does not have', { op: 'connect', from: 'urgent_job', outcome: 'timed_out', to: 'resolve' }],
    ['an end step leading on',{ op: 'connect', from: 'resolve', outcome: 'worked', to: 'unlock' }],
    ['a field the step type does not have', { op: 'setField', stepId: 'unlock', field: 'colour', value: 'red' }],
    ['a door that is not a choice', { op: 'setField', stepId: 'unlock', field: 'door', value: 'window' }],
    ['a number where a choice belongs', { op: 'setField', stepId: 'unlock', field: 'door', value: 3 }],
    ['an unknown agent tool', { op: 'addStep', type: 'agent_decides', fields: { goal: 'x', tools: ['launchRocket' as never] } }],
    ['the same tool twice', { op: 'addStep', type: 'agent_decides', fields: { goal: 'x', tools: ['reply', 'reply'] } }],
    ['a wait of zero minutes', { op: 'addStep', type: 'wait', fields: { for: 'time', minutes: 0 } }],
    ['a wait of half a minute', { op: 'addStep', type: 'wait', fields: { for: 'time', minutes: 0.5 } }],
    ['update_job pointing at a step that is not an open_job', { op: 'addStep', type: 'update_job', fields: { job: 'unlock' } }],
    ['an empty title', { op: 'setStep', stepId: 'unlock', title: '  ' }],
    ['a level on a step that code runs', { op: 'setStep', stepId: 'unlock', level: 'careful' }],
    ['asking a person first on a step that does not act', { op: 'setStep', stepId: 'resolve', acts: 'asks' }],
    ['a time budget of zero', { op: 'setLevel', timeBudgetSeconds: 0 }],
    ['a time budget over ten minutes', { op: 'setLevel', timeBudgetSeconds: 601 }],
    ['negative unlocks', { op: 'setLimits', limits: { unlocksPerStay: -1 } }],
    ['handing over after zero minutes', { op: 'setLimits', limits: { handToPersonAfterMinutes: 0 } }],
    ['a trigger on an event that cannot start a workflow', { op: 'setTrigger', trigger: { event: 'staff.said' as never } }],
  ]
  it.each(cases)('refuses %s', (_, edit) => {
    expect(applyEdit(lockout(), edit)).toEqual(refused)
  })

  it('applies a list all or nothing', () => {
    const before = lockout()
    const result = applyEdit(before, [
      { op: 'setField', stepId: 'unlock', field: 'door', value: 'gate' },
      { op: 'removeStep', stepId: 'nope' },
    ])
    expect([result.ok, before.steps[0].fields]).toEqual([false, { door: 'apartment_door' }])
  })

  it('never changes the workflow it is given', () => {
    const before = lockout()
    const copy = structuredClone(before)
    edited(before, [
      { op: 'setField', stepId: 'unlock', field: 'door', value: 'gate' },
      { op: 'connect', from: 'unlock', outcome: 'failed', to: 'urgent_job' },
      { op: 'setStep', stepId: 'unlock', title: 'Open it' },
      { op: 'removeStep', stepId: 'key_box' },
      { op: 'setLimits', limits: { unlocksPerStay: 3 } },
    ])
    expect(before).toEqual(copy)
  })
})

describe('parseEdits', () => {
  it('reads one edit or a list', () => {
    const one = { op: 'setStart', stepId: 'unlock' }
    expect([parseEdits(one), parseEdits([one, one])]).toEqual([
      { ok: true, edits: [one] },
      { ok: true, edits: [one, one] },
    ])
  })

  it.each([
    ['an unknown op', { op: 'deleteEverything' }],
    ['an extra key', { op: 'setStart', stepId: 'unlock', force: true }],
    ['a missing step id', { op: 'removeStep' }],
    ['an unknown outcome', { op: 'connect', from: 'a', outcome: 'maybe', to: 'b' }],
  ])('refuses %s', (_, input) => {
    expect(parseEdits(input)).toEqual({ ok: false, issues: expect.any(Array) })
  })
})
