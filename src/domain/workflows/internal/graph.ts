// Moving through a workflow: which outcomes a step has, where each leads, and
// what the agent may use on a step.
import { specOf, type AgentLevel, type AgentTool, type Outcome } from './catalog.ts'
import type { Step, Workflow } from './model.ts'

/** The outcomes this step can end with. A wait for a time only ends worked. */
export function outcomesOf(step: Step): readonly Outcome[] {
  if (step.type === 'wait' && (step.fields.for ?? 'time') === 'time') return ['worked']
  return specOf(step.type).outcomes
}

/**
 * The outcomes that need an edge. Timed out may go without one when the step
 * also has failed: it then follows the failed edge.
 */
export function requiredOutcomes(step: Step): Outcome[] {
  const outcomes = outcomesOf(step)
  return outcomes.filter((o) => o !== 'timed_out' || !outcomes.includes('failed'))
}

export type Next =
  /** Go on with this step. */
  | { kind: 'step'; step: Step }
  /** The step ends the run: resolved or handed to a person. */
  | { kind: 'end'; end: 'resolved' | 'handed_to_person' }
  /** Nothing leads on from here (a draft, or an outcome this step type does not have): hand the case to a person. */
  | { kind: 'no_path' }

/**
 * When a step the model works has waited too long for its decision: the model
 * or the server gave up on it (no answer came back). From then on the step
 * counts as timed out, so the run moves on instead of waiting for its
 * hand-over limit. Twice the time budget, and at least 5 minutes.
 */
export function modelStepGivenUpAt(lastChange: Date, timeBudgetSeconds: number): Date {
  return new Date(lastChange.getTime() + Math.max(5 * 60, 2 * timeBudgetSeconds) * 1000)
}

/** The step a run starts with, or null when the workflow has none. */
export function firstStep(workflow: Workflow): Step | null {
  return workflow.steps.find((s) => s.id === workflow.start) ?? null
}

/**
 * Where a run goes after `stepId` ended with `outcome`. Timed out follows
 * the failed edge when it has none of its own. Throws when the step does not
 * exist: the run and its version disagree.
 */
export function next(workflow: Workflow, stepId: string, outcome: Outcome): Next {
  const step = workflow.steps.find((s) => s.id === stepId)
  if (!step) throw new Error(`no step ${stepId} in this workflow`)
  const end = specOf(step.type).ends
  if (end) return { kind: 'end', end }
  const targetId = step.next[outcome] ?? (outcome === 'timed_out' ? step.next.failed : undefined)
  const target = targetId && workflow.steps.find((s) => s.id === targetId)
  return target ? { kind: 'step', step: target } : { kind: 'no_path' }
}

/** The agent tools a step may use: its type's, or the ones chosen on an agent step. */
export function toolsFor(step: Step): AgentTool[] {
  if (step.type === 'agent_decides') return [...(step.fields.tools ?? [])]
  return [...specOf(step.type).tools]
}

/** The agent level a step runs at: its own, or the workflow's. */
export function levelFor(workflow: Workflow, step: Step): AgentLevel {
  return step.level ?? workflow.level
}

/** The step ids reachable from the start, in the order a reader walks them (breadth first, worked before failed). */
export function walk(workflow: Workflow): string[] {
  const byId = new Map(workflow.steps.map((s) => [s.id, s]))
  const seen: string[] = []
  const queue = workflow.start && byId.has(workflow.start) ? [workflow.start] : []
  while (queue.length) {
    const id = queue.shift()!
    if (seen.includes(id)) continue
    seen.push(id)
    const step = byId.get(id)!
    for (const o of ['worked', 'failed', 'timed_out'] as const) {
      const to = step.next[o]
      if (to && byId.has(to) && !seen.includes(to)) queue.push(to)
    }
  }
  return seen
}
