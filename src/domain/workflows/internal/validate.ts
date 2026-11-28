// Is a workflow ready to publish? Every outcome leads somewhere, every step is
// reachable and can reach an end, every required field is filled.
import { specOf, type Outcome } from './catalog.ts'
import { fieldProblem, isFilled, isRequired } from './fields.ts'
import { outcomesOf, requiredOutcomes, walk } from './graph.ts'
import type { Workflow } from './model.ts'

export type IssueCode =
  /** The trigger has no condition for the agent to check. */
  | 'condition_missing'
  /** No step, or the start is not one of the steps. */
  | 'no_start'
  /** An outcome of a step leads nowhere. */
  | 'outcome_not_connected'
  /** An edge leads to a missing step or back to its own step, or the step type has no such outcome. */
  | 'broken_edge'
  /** No path from the start reaches this step. */
  | 'unreachable'
  /** From this step no path reaches an end (resolve or hand to a person): the run would loop. */
  | 'no_way_to_end'
  | 'field_missing'
  /** An unknown field, or a value the field cannot take. */
  | 'field_invalid'
  /** A level on a step where code runs, or "acts" on a step that does not act. */
  | 'setting_invalid'

export type Issue = { code: IssueCode; stepId?: string; field?: string; outcome?: Outcome; message: string }

/** Everything that keeps this workflow from being published. Empty: it may be published. */
export function validate(workflow: Workflow): Issue[] {
  const issues: Issue[] = []
  const byId = new Map(workflow.steps.map((s) => [s.id, s]))
  const titleOf = (id: string) => `“${byId.get(id)?.title ?? id}”`

  if (!workflow.trigger.condition.trim()) issues.push({ code: 'condition_missing', message: 'Say when the workflow applies' })
  if (!workflow.start || !byId.has(workflow.start)) issues.push({ code: 'no_start', message: 'Add a first step' })

  for (const step of workflow.steps) {
    const spec = specOf(step.type)
    const has = outcomesOf(step)
    for (const [outcome, to] of Object.entries(step.next) as [Outcome, string][]) {
      if (!has.includes(outcome) || !byId.has(to) || to === step.id) {
        issues.push({ code: 'broken_edge', stepId: step.id, outcome, message: `${titleOf(step.id)}: the ${outcome} edge leads nowhere valid` })
      }
    }
    for (const outcome of requiredOutcomes(step)) {
      if (!step.next[outcome]) {
        issues.push({ code: 'outcome_not_connected', stepId: step.id, outcome, message: `${titleOf(step.id)}: say what happens when it ${outcome.replace('_', ' ')}` })
      }
    }
    const fields = step.fields as Record<string, unknown>
    for (const field of Object.keys(spec.fields)) {
      if (isRequired(step, field) && !isFilled(fields[field])) {
        issues.push({ code: 'field_missing', stepId: step.id, field, message: `${titleOf(step.id)}: fill in ${field}` })
      }
    }
    for (const [field, value] of Object.entries(fields)) {
      const problem = fieldProblem(workflow, step, field, value)
      if (problem) issues.push({ code: 'field_invalid', stepId: step.id, field, message: `${titleOf(step.id)}: ${problem}` })
    }
    if (step.level && !spec.needsModel) issues.push({ code: 'setting_invalid', stepId: step.id, message: `${titleOf(step.id)}: code runs this step, it has no agent level` })
    if (step.acts && !spec.acts) issues.push({ code: 'setting_invalid', stepId: step.id, message: `${titleOf(step.id)}: this step does not act, so it cannot ask a person first` })
  }

  const reachable = new Set(walk(workflow))
  for (const step of workflow.steps) {
    if (workflow.start && byId.has(workflow.start) && !reachable.has(step.id)) {
      issues.push({ code: 'unreachable', stepId: step.id, message: `${titleOf(step.id)}: no path leads here` })
    }
  }

  // Steps that can reach an end, found backwards from the end steps.
  const ending = new Set(workflow.steps.filter((s) => specOf(s.type).ends).map((s) => s.id))
  for (let grew = true; grew; ) {
    grew = false
    for (const step of workflow.steps) {
      if (!ending.has(step.id) && Object.values(step.next).some((to) => ending.has(to))) {
        ending.add(step.id)
        grew = true
      }
    }
  }
  // A step with an open outcome is reported above; this catches loops.
  for (const step of workflow.steps) {
    const allConnected = requiredOutcomes(step).every((o) => step.next[o])
    if (reachable.has(step.id) && allConnected && !ending.has(step.id)) {
      issues.push({ code: 'no_way_to_end', stepId: step.id, message: `${titleOf(step.id)}: no path from here resolves the case or hands it to a person` })
    }
  }
  return issues
}
