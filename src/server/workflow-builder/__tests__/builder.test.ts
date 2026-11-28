import { describe, expect, it } from 'vitest'
import { applyEdit, diff, emptyWorkflow, validate, type Edit, type Workflow } from '../../../domain/workflows/index.ts'
import { createWorkflowBuilder, scriptedBuilderModel, type BuilderModel, type BuilderPrompt } from '../index.ts'

/** A model that gives these answers in turn, and remembers the prompts it got. */
function answering(...answers: unknown[]): BuilderModel & { prompts: BuilderPrompt[] } {
  const prompts: BuilderPrompt[] = []
  return {
    name: 'test',
    prompts,
    propose: async (prompt) => {
      prompts.push(prompt)
      const next = answers.shift()
      if (next instanceof Error) throw next
      return next
    },
  }
}

const START: Workflow = emptyWorkflow({ topic: 'wifi', condition: 'The guest asks for the wifi password.' })
const TELL: Edit[] = [
  { op: 'addStep', type: 'tell_guest', id: 'tell', fields: { message: 'It is on the router.' } },
  { op: 'addStep', type: 'resolve_case', id: 'done', after: { stepId: 'tell', outcome: 'worked' } },
]
const applied = (workflow: Workflow, edits: Edit[]) => {
  const result = applyEdit(workflow, edits)
  if (!result.ok) throw new Error(result.reason)
  return result.workflow
}
const ask = (model: BuilderModel, message = 'Tell them the password is on the router') =>
  createWorkflowBuilder({ model }).answer({ workflow: START, message, history: [] })

describe('the builder answers an admin', () => {
  it('proposes edits that apply, with the resulting workflow and what changed', async () => {
    const after = applied(START, TELL)
    expect(await ask(answering({ kind: 'edits', text: 'Added two steps.', edits: TELL }))).toEqual({
      kind: 'edits',
      text: 'Added two steps.',
      edits: TELL,
      workflow: after,
      changes: diff(START, after),
    })
  })

  it.each([
    ['a question', { kind: 'question', text: 'Which door?' }],
    ['an explanation', { kind: 'explanation', text: 'It tells the guest and resolves the case.' }],
  ])('passes on %s', async (_, answer) => {
    expect(await ask(answering(answer))).toEqual(answer)
  })

  it('edits that change nothing come back as an explanation', async () => {
    expect(await ask(answering({ kind: 'edits', text: 'Already so.', edits: [{ op: 'setLevel', level: 'balanced' }] }))).toEqual({
      kind: 'explanation',
      text: 'Already so.',
    })
  })
})

describe('a model answer the canvas could not apply', () => {
  it.each([
    ['edits applyEdit refuses', { kind: 'edits', text: 'Done.', edits: [{ op: 'connect', from: 'tell', outcome: 'worked', to: 'nowhere' }] }],
    ['edits that do not parse', { kind: 'edits', text: 'Done.', edits: [{ op: 'paint', colour: 'red' }] }],
    ['an answer that is not one', 'sure, I did it'],
  ])('%s is sent back once with the reason, and the second answer counts', async (_, first) => {
    const model = answering(first, { kind: 'edits', text: 'Added two steps.', edits: TELL })
    const answer = await ask(model)
    expect({ kind: answer.kind, toldWhy: typeof model.prompts[1]?.problem }).toEqual({ kind: 'edits', toldWhy: 'string' })
  })

  it('refused twice, the builder says it could not make the change and proposes nothing', async () => {
    const bad = { kind: 'edits', text: 'Done.', edits: [{ op: 'removeStep', stepId: 'ghost' }] }
    const model = answering(bad, bad, { kind: 'edits', text: 'Never asked.', edits: TELL })
    const answer = await ask(model)
    expect({ kind: answer.kind, asked: model.prompts.length }).toEqual({ kind: 'explanation', asked: 2 })
  })

  it('a model that fails says so instead of throwing', async () => {
    expect((await ask(answering(new Error('quota')))).kind).toBe('explanation')
  })
})

describe('the scripted builder, used without a model key', () => {
  const scripted = createWorkflowBuilder({ model: scriptedBuilderModel })

  it('builds S02’s lockout path from one sentence into a workflow that can be published', async () => {
    const answer = await scripted.answer({
      workflow: emptyWorkflow(),
      message: 'When a guest is locked out, try a remote unlock, then the key box, then call maintenance',
      history: [],
    })
    expect({ kind: answer.kind, issues: answer.kind === 'edits' ? validate(answer.workflow) : null }).toEqual({ kind: 'edits', issues: [] })
  })

  it('makes the steps that act ask the night phone first at night', async () => {
    const lockout = await scripted.answer({ workflow: emptyWorkflow(), message: 'guest locked out', history: [] })
    if (lockout.kind !== 'edits') throw new Error('expected edits')
    const answer = await scripted.answer({ workflow: lockout.workflow, message: 'At night, ask before unlocking', history: [] })
    const acts = answer.kind === 'edits' ? Object.fromEntries(answer.workflow.steps.filter((s) => s.acts).map((s) => [s.id, s.acts])) : null
    expect(acts).toEqual({ unlock: 'asks_at_night', key_box: 'asks_at_night', urgent_job: 'asks_at_night' })
  })
})
