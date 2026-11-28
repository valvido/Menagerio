// S02's lockout path, built the way the canvas builds it: edits on an empty workflow.
import { applyEdit, emptyWorkflow, type Edit, type Workflow } from '../index.ts'

export const LOCKOUT_EDITS: Edit[] = [
  { op: 'setTrigger', trigger: { topic: 'access', condition: 'The guest cannot get into the apartment.' } },
  { op: 'addStep', type: 'unlock_door', id: 'unlock', fields: { door: 'apartment_door' } },
  { op: 'addStep', type: 'give_key_box_code', id: 'key_box', after: { stepId: 'unlock', outcome: 'failed' } },
  {
    op: 'addStep',
    type: 'open_job',
    id: 'urgent_job',
    title: 'Urgent job for Property Management',
    fields: { kind: 'repair', team: 'property_management', urgency: 'urgent', scope: 'unit', title: 'Guest cannot get in' },
    after: { stepId: 'key_box', outcome: 'failed' },
  },
  { op: 'addStep', type: 'hand_to_person', id: 'hand_over', fields: { reason: 'rule' }, after: { stepId: 'urgent_job', outcome: 'worked' } },
  { op: 'addStep', type: 'resolve_case', id: 'resolve', after: { stepId: 'unlock', outcome: 'worked' } },
  { op: 'connect', from: 'key_box', outcome: 'worked', to: 'resolve' },
]

/** unlock → worked: resolve, failed: key_box → worked: resolve, failed: urgent_job → hand_over */
export function lockout(): Workflow {
  const result = applyEdit(emptyWorkflow(), LOCKOUT_EDITS)
  if (!result.ok) throw new Error(result.reason)
  return result.workflow
}

/** Applies edits that must work. */
export function edited(workflow: Workflow, edits: Edit | Edit[]): Workflow {
  const result = applyEdit(workflow, edits)
  if (!result.ok) throw new Error(result.reason)
  return result.workflow
}
