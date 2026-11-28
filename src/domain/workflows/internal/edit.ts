// The edits a person makes on the canvas, and the builder chat makes for them.
// An edit that would break the graph's structure is refused; a draft may
// still be incomplete (empty fields, open outcomes), which `validate` reports.
import { z } from 'zod'
import { ACTS, AGENT_LEVELS, OUTCOMES, STEP_TYPE_NAMES, specOf, type Acts, type AgentLevel, type FieldValue, type Outcome, type StepType } from './catalog.ts'
import { fieldProblem } from './fields.ts'
import { outcomesOf, requiredOutcomes } from './graph.ts'
import { LIMIT_MAX, STEP_ID, TIME_BUDGET, triggerSchema, type Limits, type Step, type Trigger, type Workflow } from './model.ts'

export type Edit =
  /**
   * Adds a step. With `after`, that outcome of that step now leads to the new
   * step, and the step it led to before follows the new step's first outcome.
   * Into an empty workflow, the new step becomes the start.
   */
  | { op: 'addStep'; type: StepType; id?: string; title?: string; fields?: Record<string, FieldValue>; after?: { stepId: string; outcome: Outcome } }
  /** Removes a step and every edge into it. Removing the start makes the step it led to on worked the start. */
  | { op: 'removeStep'; stepId: string }
  /** Points an outcome of a step at another step; `to: null` disconnects it. */
  | { op: 'connect'; from: string; outcome: Outcome; to: string | null }
  | { op: 'setStart'; stepId: string }
  /** `value: null` empties the field. */
  | { op: 'setField'; stepId: string; field: string; value: FieldValue | null }
  /** The step's name, its own agent level (null: the workflow's), and whether it asks a person first. */
  | { op: 'setStep'; stepId: string; title?: string; level?: AgentLevel | null; acts?: Acts }
  | { op: 'setTrigger'; trigger: Partial<Trigger> }
  | { op: 'setLevel'; level?: AgentLevel; timeBudgetSeconds?: number }
  | { op: 'setLimits'; limits: Partial<Limits> }

export type EditResult = { ok: true; workflow: Workflow } | { ok: false; reason: string }

const stepId = z.string().regex(STEP_ID)
const fieldValue = z.union([z.string(), z.number(), z.array(z.string())])
const editSchema = z.discriminatedUnion('op', [
  z.strictObject({
    op: z.literal('addStep'),
    type: z.enum(STEP_TYPE_NAMES as [StepType, ...StepType[]]),
    id: stepId.optional(),
    title: z.string().optional(),
    fields: z.record(z.string(), fieldValue).optional(),
    after: z.strictObject({ stepId, outcome: z.enum(OUTCOMES) }).optional(),
  }),
  z.strictObject({ op: z.literal('removeStep'), stepId }),
  z.strictObject({ op: z.literal('connect'), from: stepId, outcome: z.enum(OUTCOMES), to: stepId.nullable() }),
  z.strictObject({ op: z.literal('setStart'), stepId }),
  z.strictObject({ op: z.literal('setField'), stepId, field: z.string().max(40), value: fieldValue.nullable() }),
  z.strictObject({ op: z.literal('setStep'), stepId, title: z.string().optional(), level: z.enum(AGENT_LEVELS).nullable().optional(), acts: z.enum(ACTS).optional() }),
  z.strictObject({ op: z.literal('setTrigger'), trigger: triggerSchema.partial() }),
  z.strictObject({ op: z.literal('setLevel'), level: z.enum(AGENT_LEVELS).optional(), timeBudgetSeconds: z.number().optional() }),
  z.strictObject({
    op: z.literal('setLimits'),
    limits: z.strictObject({ unlocksPerStay: z.number(), maxCompensationEur: z.number(), handToPersonAfterMinutes: z.number() }).partial(),
  }),
])

/** Reads edits from a request body or the builder's model answer: one edit or a list. */
export function parseEdits(input: unknown): { ok: true; edits: Edit[] } | { ok: false; issues: string[] } {
  const parsed = z.union([editSchema, z.array(editSchema).max(100)]).safeParse(input)
  if (!parsed.success) return { ok: false, issues: parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`) }
  return { ok: true, edits: (Array.isArray(parsed.data) ? parsed.data : [parsed.data]) as Edit[] }
}

/**
 * Applies one edit, or a list of edits all or nothing. Never changes its
 * input. Refuses an edit that names a missing step, a field or outcome the
 * step type does not have, a value the field cannot take, an edge from a step
 * to itself, or a setting out of range.
 */
export function applyEdit(workflow: Workflow, edits: Edit | Edit[]): EditResult {
  let current = workflow
  for (const edit of Array.isArray(edits) ? edits : [edits]) {
    const result = applyOne(current, edit)
    if (!result.ok) return result
    current = result.workflow
  }
  return { ok: true, workflow: current }
}

const refuse = (reason: string): EditResult => ({ ok: false, reason })
const ok = (workflow: Workflow): EditResult => ({ ok: true, workflow })

/** The first free id like unlock_door_2. */
function freeId(workflow: Workflow, type: StepType): string {
  const taken = new Set(workflow.steps.map((s) => s.id))
  for (let n = 1; ; n++) {
    const id = `${type}_${n}`
    if (!taken.has(id)) return id
  }
}

const withStep = (workflow: Workflow, id: string, change: (step: Step) => Step): Workflow => ({
  ...workflow,
  steps: workflow.steps.map((s) => (s.id === id ? change(s) : s)),
})

const isWholeIn = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max

function applyOne(workflow: Workflow, edit: Edit): EditResult {
  const find = (id: string) => workflow.steps.find((s) => s.id === id)
  const stepRef = 'stepId' in edit ? edit.stepId : edit.op === 'connect' ? edit.from : undefined
  const step = stepRef === undefined ? undefined : find(stepRef)
  if (stepRef !== undefined && !step) return refuse(`there is no step ${stepRef}`)

  switch (edit.op) {
    case 'addStep': {
      if (!STEP_TYPE_NAMES.includes(edit.type)) {
        return refuse(`there is no step type ${edit.type}`)
      }
      const id = edit.id ?? freeId(workflow, edit.type)
      if (!STEP_ID.test(id)) return refuse(`${id} is not a valid step id`)
      if (find(id)) return refuse(`there already is a step ${id}`)
      const title = (edit.title ?? specOf(edit.type).label).trim()
      if (!title) return refuse('a step needs a title')
      const added = { id, type: edit.type, title, fields: {}, next: {} } as Step
      for (const [field, value] of Object.entries(edit.fields ?? {})) {
        const problem = fieldProblem({ ...workflow, steps: [...workflow.steps, added] }, added, field, value)
        if (problem) return refuse(problem)
        ;(added.fields as Record<string, FieldValue>)[field] = value
      }
      if (!edit.after) {
        const steps = [...workflow.steps, added]
        return ok({ ...workflow, steps, start: workflow.start ?? id })
      }
      const from = find(edit.after.stepId)
      if (!from) return refuse(`there is no step ${edit.after.stepId}`)
      const { outcome } = edit.after
      if (!outcomesOf(from).includes(outcome)) return refuse(`“${from.title}” has no outcome ${outcome}`)
      const before = from.next[outcome]
      const first = requiredOutcomes(added)[0]
      if (before && first) added.next = { [first]: before }
      const steps = [...workflow.steps.map((s) => (s.id === from.id ? { ...s, next: { ...s.next, [outcome]: id } } : s)), added] as Step[]
      return ok({ ...workflow, steps })
    }
    case 'removeStep': {
      const steps = workflow.steps
        .filter((s) => s.id !== step!.id)
        .map((s) => {
          const next = Object.fromEntries(Object.entries(s.next).filter(([, to]) => to !== step!.id))
          // An update_job pointing at the removed job step loses that field.
          const fields = Object.fromEntries(Object.entries(s.fields).filter(([, v]) => !(s.type === 'update_job' && v === step!.id)))
          return { ...s, next, fields } as Step
        })
      const start = workflow.start === step!.id ? (step!.next.worked ?? null) : workflow.start
      return ok({ ...workflow, steps, start: start && steps.some((s) => s.id === start) ? start : null })
    }
    case 'connect': {
      if (!outcomesOf(step!).includes(edit.outcome)) return refuse(`“${step!.title}” has no outcome ${edit.outcome}`)
      if (edit.to === null) {
        const next = { ...step!.next }
        delete next[edit.outcome]
        return ok(withStep(workflow, step!.id, (s) => ({ ...s, next }) as Step))
      }
      if (edit.to === step!.id) return refuse('a step cannot lead to itself')
      if (!find(edit.to)) return refuse(`there is no step ${edit.to}`)
      return ok(withStep(workflow, step!.id, (s) => ({ ...s, next: { ...s.next, [edit.outcome]: edit.to } }) as Step))
    }
    case 'setStart':
      return ok({ ...workflow, start: step!.id })
    case 'setField': {
      if (edit.value === null) {
        const fields = { ...step!.fields } as Record<string, unknown>
        if (!Object.hasOwn(specOf(step!.type).fields, edit.field)) return refuse(`a ${step!.type} step has no field ${edit.field}`)
        delete fields[edit.field]
        return ok(withStep(workflow, step!.id, (s) => ({ ...s, fields }) as Step))
      }
      const problem = fieldProblem(workflow, step!, edit.field, edit.value)
      if (problem) return refuse(problem)
      return ok(withStep(workflow, step!.id, (s) => ({ ...s, fields: { ...s.fields, [edit.field]: edit.value } }) as Step))
    }
    case 'setStep': {
      const spec = specOf(step!.type)
      if (edit.title !== undefined && !edit.title.trim()) return refuse('a step needs a title')
      if (edit.title !== undefined && edit.title.trim().length > 120) return refuse('a title has at most 120 characters')
      if (edit.level && !spec.needsModel) return refuse(`code runs “${step!.title}”, it has no agent level`)
      if (edit.acts && !spec.acts) return refuse(`“${step!.title}” does not act, so it cannot ask a person first`)
      return ok(
        withStep(workflow, step!.id, (s) => {
          const changed = { ...s } as Step
          if (edit.title !== undefined) changed.title = edit.title.trim()
          if (edit.level === null) delete changed.level
          else if (edit.level) changed.level = edit.level
          if (edit.acts) changed.acts = edit.acts
          return changed
        }),
      )
    }
    case 'setTrigger': {
      const trigger = { ...workflow.trigger, ...edit.trigger }
      const parsed = triggerSchema.safeParse(trigger)
      if (!parsed.success) return refuse('the trigger needs a known event, a topic of at most 80 and a condition of at most 1000 characters')
      return ok({ ...workflow, trigger: parsed.data })
    }
    case 'setLevel': {
      const budget = edit.timeBudgetSeconds
      if (budget !== undefined && !isWholeIn(budget, TIME_BUDGET.min, TIME_BUDGET.max)) {
        return refuse(`the time budget is ${TIME_BUDGET.min} to ${TIME_BUDGET.max} seconds`)
      }
      if (edit.level && !AGENT_LEVELS.includes(edit.level)) return refuse(`there is no agent level ${edit.level}`)
      return ok({ ...workflow, level: edit.level ?? workflow.level, timeBudgetSeconds: budget ?? workflow.timeBudgetSeconds })
    }
    case 'setLimits': {
      const limits = { ...workflow.limits, ...edit.limits }
      const min: Limits = { unlocksPerStay: 0, maxCompensationEur: 0, handToPersonAfterMinutes: 1 }
      for (const key of Object.keys(limits) as (keyof Limits)[]) {
        if (!(key in LIMIT_MAX)) return refuse(`there is no limit ${key}`)
        if (!isWholeIn(limits[key], min[key], LIMIT_MAX[key])) return refuse(`${key} is a whole number from ${min[key]} to ${LIMIT_MAX[key]}`)
      }
      return ok({ ...workflow, limits })
    }
  }
}
