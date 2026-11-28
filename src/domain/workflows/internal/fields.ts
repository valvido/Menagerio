// Checking one field value of a step against the catalog.
import { AGENT_TOOLS, specOf, type FieldSpec } from './catalog.ts'
import type { Step, Workflow } from './model.ts'

export const fieldSpecOf = (step: Pick<Step, 'type'>, field: string): FieldSpec | undefined =>
  Object.hasOwn(specOf(step.type).fields, field) ? (specOf(step.type).fields as Record<string, FieldSpec>)[field] : undefined

/** Why `value` cannot be field `field` of `step`, or null when it can. */
export function fieldProblem(workflow: Workflow, step: Pick<Step, 'id' | 'type'>, field: string, value: unknown): string | null {
  const spec = fieldSpecOf(step, field)
  if (!spec) return `a ${step.type} step has no field ${field}`
  switch (spec.kind) {
    case 'text':
      return typeof value === 'string' && value.length <= 2000 ? null : `${field} must be text of at most 2000 characters`
    case 'number':
      return typeof value === 'number' && Number.isInteger(value) && value >= spec.min && value <= spec.max
        ? null
        : `${field} must be a whole number from ${spec.min} to ${spec.max}`
    case 'choice':
      return typeof value === 'string' && Object.hasOwn(spec.options, value) ? null : `${field} must be one of ${Object.keys(spec.options).join(', ')}`
    case 'tools':
      return Array.isArray(value) && value.every((t) => (AGENT_TOOLS as readonly unknown[]).includes(t)) && new Set(value).size === value.length
        ? null
        : `${field} must be a list of agent tools, each once`
    case 'step': {
      const target = typeof value === 'string' ? workflow.steps.find((s) => s.id === value) : undefined
      return target && target.id !== step.id && target.type === spec.stepType ? null : `${field} must be the id of a ${spec.stepType} step`
    }
  }
}

/** Whether a field counts as filled: text with words, a list with an item. */
export const isFilled = (value: unknown) =>
  value !== undefined && value !== null && !(typeof value === 'string' && value.trim() === '') && !(Array.isArray(value) && value.length === 0)

/** Whether `field` must be filled on this step, given its other fields. */
export function isRequired(step: Step, field: string): boolean {
  const spec = specOf(step.type)
  const when = (spec.requiredWhen as Record<string, { field: string; is: string }> | undefined)?.[field]
  if (when) return (step.fields as Record<string, unknown>)[when.field] === when.is
  return fieldSpecOf(step, field)?.required ?? false
}
