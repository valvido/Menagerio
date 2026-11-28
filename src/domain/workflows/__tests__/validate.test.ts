import { describe, expect, it } from 'vitest'
import { emptyWorkflow, validate, type Issue, type Workflow } from '../index.ts'
import { edited, lockout } from './fixtures.ts'

const codes = (workflow: Workflow) => validate(workflow).map(({ code, stepId, field, outcome }: Issue) => ({ code, stepId, field, outcome }))
const issue = (code: Issue['code'], more: Partial<Issue> = {}) => ({ code, stepId: undefined, field: undefined, outcome: undefined, ...more })

describe('validate', () => {
  it('a complete lockout path may be published', () => {
    expect(validate(lockout())).toEqual([])
  })

  it('an empty workflow needs a condition and a first step', () => {
    expect(codes(emptyWorkflow())).toEqual([issue('condition_missing'), issue('no_start')])
  })

  it('every outcome must lead somewhere', () => {
    const workflow = edited(lockout(), { op: 'connect', from: 'key_box', outcome: 'failed', to: null })
    expect(codes(workflow)).toEqual([issue('outcome_not_connected', { stepId: 'key_box', outcome: 'failed' }), issue('unreachable', { stepId: 'urgent_job' }), issue('unreachable', { stepId: 'hand_over' })])
  })

  it('timed out may go without an edge when the step also has failed: it follows failed', () => {
    const workflow = edited(lockout(), {
      op: 'addStep',
      type: 'agent_decides',
      id: 'think',
      fields: { goal: 'Get the guest in', tools: ['unlockDoor'] },
      after: { stepId: 'key_box', outcome: 'failed' },
    })
    const done = edited(workflow, { op: 'connect', from: 'think', outcome: 'failed', to: 'hand_over' })
    expect(validate(done)).toEqual([])
  })

  it('a wait for an event needs its timed out edge, a wait for a time does not have one', () => {
    const waitForGuest = edited(lockout(), {
      op: 'addStep',
      type: 'wait',
      id: 'inside',
      fields: { for: 'guest.said', what: 'the guest is in', minutes: 10 },
      after: { stepId: 'unlock', outcome: 'worked' },
    })
    const waitForTime = edited(waitForGuest, { op: 'setField', stepId: 'inside', field: 'for', value: 'time' })
    expect([codes(waitForGuest), codes(waitForTime)]).toEqual([[issue('outcome_not_connected', { stepId: 'inside', outcome: 'timed_out' })], []])
  })

  it('a step no path leads to is unreachable', () => {
    const workflow = edited(lockout(), { op: 'addStep', type: 'resolve_case', id: 'orphan' })
    expect(codes(workflow)).toEqual([issue('unreachable', { stepId: 'orphan' })])
  })

  it('a loop with no way out to an end is refused', () => {
    const workflow = edited(emptyWorkflow({ condition: 'The guest is cold.' }), [
      { op: 'addStep', type: 'tell_guest', id: 'a', fields: { message: 'Hold the reset button.' } },
      { op: 'addStep', type: 'wait', id: 'b', fields: { for: 'time', minutes: 5 }, after: { stepId: 'a', outcome: 'worked' } },
      { op: 'connect', from: 'b', outcome: 'worked', to: 'a' },
    ])
    expect(codes(workflow)).toEqual([issue('no_way_to_end', { stepId: 'a' }), issue('no_way_to_end', { stepId: 'b' })])
  })

  it('required fields must be filled, and some only for one kind of change', () => {
    const workflow = edited(lockout(), [
      { op: 'setField', stepId: 'unlock', field: 'door', value: null },
      { op: 'setField', stepId: 'urgent_job', field: 'title', value: '   ' },
      {
        op: 'addStep',
        type: 'update_job',
        id: 'hand_job',
        fields: { job: 'urgent_job', change: 'hand_to' },
        after: { stepId: 'urgent_job', outcome: 'worked' },
      },
      { op: 'connect', from: 'hand_job', outcome: 'failed', to: 'hand_over' },
    ])
    expect(codes(workflow)).toEqual([
      issue('field_missing', { stepId: 'unlock', field: 'door' }),
      issue('field_missing', { stepId: 'urgent_job', field: 'title' }),
      issue('field_missing', { stepId: 'hand_job', field: 'team' }),
    ])
  })

  it('an agent step needs at least one tool', () => {
    const workflow = edited(lockout(), [
      { op: 'addStep', type: 'agent_decides', id: 'think', fields: { goal: 'Get the guest in', tools: [] }, after: { stepId: 'key_box', outcome: 'failed' } },
      { op: 'connect', from: 'think', outcome: 'failed', to: 'hand_over' },
    ])
    expect(codes(workflow)).toEqual([issue('field_missing', { stepId: 'think', field: 'tools' })])
  })

  it('reports what applyEdit would have refused, for a workflow read from the database', () => {
    const workflow = lockout()
    const unlock = workflow.steps[0]
    const broken: Workflow = {
      ...workflow,
      steps: [
        { ...unlock, fields: { door: 'window' } as never, next: { ...unlock.next, timed_out: 'nowhere' }, level: 'careful' },
        ...workflow.steps.slice(1),
      ],
    }
    expect(codes(broken)).toEqual([
      issue('broken_edge', { stepId: 'unlock', outcome: 'timed_out' }),
      issue('field_invalid', { stepId: 'unlock', field: 'door' }),
      issue('setting_invalid', { stepId: 'unlock' }),
    ])
  })
})
