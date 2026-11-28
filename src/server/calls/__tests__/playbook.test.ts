import { describe, expect, it } from 'vitest'
import { ruleSteps, workflowSteps } from '../index.ts'

// The playbook steps Live assist shows: from a rule's text until workflows run, then from the workflow.

describe('a rule as steps', () => {
  it('each numbered line is a step, and a line without a number belongs to the step before', () => {
    expect(ruleSteps('1. Ask who is staying.\n2. Ask what the display shows.\n\n3) Walk through the reset.\nNever touch any gas part.')).toEqual([
      { n: 1, text: 'Ask who is staying.' },
      { n: 2, text: 'Ask what the display shows.' },
      { n: 3, text: 'Walk through the reset. Never touch any gas part.' },
    ])
  })

  it('a rule without numbers is one step', () => {
    expect(ruleSteps('Say sorry and send a cleaner.')).toEqual([{ n: 1, text: 'Say sorry and send a cleaner.' }])
  })
})

describe('a workflow as steps', () => {
  it('follows the run from the start along the outcomes, unreachable steps last', () => {
    const step = (id: string, next: Record<string, string> = {}) => ({ id, title: id, next })
    const graph = { start: 'reset', steps: [step('orphan'), step('resolve'), step('job', { worked: 'resolve' }), step('reset', { worked: 'resolve', failed: 'job' })] }
    expect(workflowSteps(graph).map((s) => s.id)).toEqual(['reset', 'resolve', 'job', 'orphan'])
  })
})
