import { describe, expect, it } from 'vitest'
import { applyEdit, emptyWorkflow, type Edit, type Workflow } from '../../../../../../domain/workflows'
import { layout, TRIGGER } from '../layout'

const built = (edits: Edit[]): Workflow => {
  const result = applyEdit(emptyWorkflow(), edits)
  if (!result.ok) throw new Error(result.reason)
  return result.workflow
}

/** unlock → worked: resolve · failed: key box → worked: resolve (paths meet) · failed: hand over */
const LOCKOUT = built([
  { op: 'addStep', type: 'unlock_door', id: 'unlock' },
  { op: 'addStep', type: 'resolve_case', id: 'resolve', after: { stepId: 'unlock', outcome: 'worked' } },
  { op: 'addStep', type: 'give_key_box_code', id: 'key_box', after: { stepId: 'unlock', outcome: 'failed' } },
  { op: 'connect', from: 'key_box', outcome: 'worked', to: 'resolve' },
  { op: 'addStep', type: 'hand_to_person', id: 'hand', after: { stepId: 'key_box', outcome: 'failed' } },
])

const cellsOf = (w: Workflow) => Object.fromEntries([...layout(w).cells].map(([id, c]) => [id, [c.col, c.row]]))
const edgesOf = (w: Workflow) => layout(w).edges.map((e) => `${e.from} ${e.label ? `${e.label} → ` : '→ '}${e.to}: ${e.shape}`)

describe('the canvas layout', () => {
  it('puts the trigger on top, the first outcome below, the others to the right', () => {
    expect(cellsOf(LOCKOUT)).toEqual({ [TRIGGER]: [0, 0], unlock: [0, 1], resolve: [0, 2], key_box: [1, 1], hand: [2, 1] })
  })

  it('draws two paths that meet as an elbow', () => {
    expect(edgesOf(LOCKOUT)).toEqual([
      `${TRIGGER} → unlock: down`,
      'unlock worked → resolve: down',
      'unlock failed → key_box: right',
      'key_box worked → resolve: elbow',
      'key_box failed → hand: right',
    ])
  })

  it('draws two outcomes into the same step as one edge with both labels', () => {
    const w = built([
      { op: 'addStep', type: 'notify_on_call', id: 'notify' },
      { op: 'addStep', type: 'hand_to_person', id: 'hand', after: { stepId: 'notify', outcome: 'worked' } },
      { op: 'connect', from: 'notify', outcome: 'failed', to: 'hand' },
    ])
    expect(edgesOf(w)).toEqual([`${TRIGGER} → notify: down`, 'notify worked, nobody on call → hand: down'])
  })

  it('gives every step its own place, also steps no path reaches yet', () => {
    const w = built([
      { op: 'addStep', type: 'unlock_door', id: 'unlock' },
      { op: 'addStep', type: 'tell_guest', id: 'loose_a' },
      { op: 'addStep', type: 'tell_guest', id: 'loose_b' },
    ])
    const places = Object.values(cellsOf(w)).map(String)
    expect({ placed: places.length, distinct: new Set(places).size }).toEqual({ placed: 4, distinct: 4 })
  })

  it('an empty workflow is just the trigger', () => {
    expect({ cells: cellsOf(emptyWorkflow()), edges: edgesOf(emptyWorkflow()) }).toEqual({ cells: { [TRIGGER]: [0, 0] }, edges: [] })
  })
})
