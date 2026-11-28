// A workflow in plain words: for the agent's prompt, the list of workflows,
// and the changes between two versions that the builder chat highlights.
import { ACTS_LABEL, LEVELS, OUTCOMES, TRIGGER_LABEL, outcomeLabel, specOf, type FieldSpec } from './catalog.ts'
import { fieldSpecOf } from './fields.ts'
import { outcomesOf, walk } from './graph.ts'
import type { Limits, Step, Workflow } from './model.ts'

/** One step in plain words, from its type and fields: the subtitle of its node. */
export function describeStep(step: Step): string {
  return (specOf(step.type).describe as (fields: unknown) => string)(step.fields)
}

const LIMIT_WORDS: Record<keyof Limits, (n: number) => string> = {
  unlocksPerStay: (n) => (n === 0 ? 'no remote unlocks' : `at most ${n} remote unlock${n === 1 ? '' : 's'} per stay`),
  maxCompensationEur: (n) => (n === 0 ? 'no compensation' : `compensation up to ${n} EUR`),
  handToPersonAfterMinutes: (n) => `a person after ${n} min`,
}

/** When the workflow applies, e.g. "Guest says · access: The guest cannot get in." */
export function describeTrigger(workflow: Workflow): string {
  const { event, topic, condition } = workflow.trigger
  return `${TRIGGER_LABEL[event]}${topic.trim() ? ` · ${topic.trim()}` : ''}: ${condition.trim() || '…'}`
}

/** The whole workflow in plain words, one line each: when, level and limits, then each step in the order a run meets them. */
export function summary(workflow: Workflow): string {
  const order = walk(workflow)
  const rest = workflow.steps.map((s) => s.id).filter((id) => !order.includes(id))
  const numberOf = new Map([...order, ...rest].map((id, i) => [id, i + 1]))
  const byId = new Map(workflow.steps.map((s) => [s.id, s]))
  const lines = [
    `When: ${describeTrigger(workflow)}`,
    `Agent level ${LEVELS[workflow.level].label}, up to ${workflow.timeBudgetSeconds} s per decision. Limits: ` +
      (Object.keys(LIMIT_WORDS) as (keyof Limits)[]).map((k) => LIMIT_WORDS[k](workflow.limits[k])).join(', ') +
      '.',
  ]
  for (const id of [...order, ...rest]) {
    const step = byId.get(id)!
    const spec = specOf(step.type)
    const notes = [
      step.level && step.level !== workflow.level ? `at level ${LEVELS[step.level].label}` : null,
      step.acts && step.acts !== 'runs' ? ACTS_LABEL[step.acts].toLowerCase() : null,
      order.includes(id) ? null : 'not reached',
    ].filter(Boolean)
    const edges = spec.ends
      ? [spec.ends === 'resolved' ? 'The case is resolved.' : 'The case goes to Needs you.']
      : outcomesOf(step).map((o) => {
          const to = step.next[o] ?? (o === 'timed_out' ? step.next.failed : undefined)
          const label = outcomeLabel(step.type, o)
          return `${label[0].toUpperCase()}${label.slice(1)}: ${to && byId.has(to) ? `go to ${numberOf.get(to)}` : 'not decided yet'}.`
        })
    lines.push(`${numberOf.get(id)}. ${step.title}: ${describeStep(step)}${notes.length ? ` (${notes.join(', ')})` : ''}. ${edges.join(' ')}`)
  }
  return lines.join('\n')
}

/** One difference between two versions. stepId null: a setting of the whole workflow. */
export type Change = {
  stepId: string | null
  change: 'added' | 'removed' | 'changed'
  /** What changed, e.g. "Door", "Failed leads to", "Agent level". */
  what: string
  before: string | null
  after: string | null
}

function showValue(spec: FieldSpec | undefined, value: unknown, steps: Step[]): string | null {
  if (value === undefined || value === null || value === '') return null
  if (!spec) return String(value)
  switch (spec.kind) {
    case 'choice':
      return spec.options[String(value)] ?? String(value)
    case 'tools':
      return Array.isArray(value) ? value.join(', ') : String(value)
    case 'number':
      return `${value}${spec.unit ? ` ${spec.unit}` : ''}`
    case 'step':
      return steps.find((s) => s.id === value)?.title ?? String(value)
    case 'text':
      return String(value)
  }
}

/**
 * What changed from `before` to `after`, step by step, in plain words. Steps
 * are matched by id. Empty when nothing changed.
 */
export function diff(before: Workflow, after: Workflow): Change[] {
  const changes: Change[] = []
  const setting = (what: string, a: string | null, b: string | null) => {
    if (a !== b) changes.push({ stepId: null, change: 'changed', what, before: a, after: b })
  }
  const title = (w: Workflow, id: string | null | undefined) => (id ? (w.steps.find((s) => s.id === id)?.title ?? id) : null)

  setting('When', describeTrigger(before), describeTrigger(after))
  setting('Agent level', LEVELS[before.level].label, LEVELS[after.level].label)
  setting('Time per decision', `${before.timeBudgetSeconds} s`, `${after.timeBudgetSeconds} s`)
  for (const key of Object.keys(LIMIT_WORDS) as (keyof Limits)[]) {
    setting('Limit', LIMIT_WORDS[key](before.limits[key]), LIMIT_WORDS[key](after.limits[key]))
  }
  setting('First step', title(before, before.start), title(after, after.start))

  const old = new Map(before.steps.map((s) => [s.id, s]))
  const now = new Map(after.steps.map((s) => [s.id, s]))
  for (const step of before.steps) {
    if (!now.has(step.id)) changes.push({ stepId: step.id, change: 'removed', what: 'Step', before: step.title, after: null })
  }
  for (const b of after.steps) {
    const a = old.get(b.id)
    if (!a) {
      changes.push({ stepId: b.id, change: 'added', what: 'Step', before: null, after: `${b.title}: ${describeStep(b)}` })
      continue
    }
    const step = (what: string, x: string | null, y: string | null) => {
      if (x !== y) changes.push({ stepId: b.id, change: 'changed', what, before: x, after: y })
    }
    step('Title', a.title, b.title)
    step('Kind of step', specOf(a.type).label, specOf(b.type).label)
    const fields = new Set([...Object.keys(a.fields), ...Object.keys(b.fields)])
    for (const field of fields) {
      const spec = fieldSpecOf(b, field) ?? fieldSpecOf(a, field)
      const x = showValue(spec, (a.fields as Record<string, unknown>)[field], before.steps)
      const y = showValue(spec, (b.fields as Record<string, unknown>)[field], after.steps)
      step(spec?.label ?? field, x, y)
    }
    step('Agent level', a.level ? LEVELS[a.level].label : null, b.level ? LEVELS[b.level].label : null)
    step('Who acts', ACTS_LABEL[a.acts ?? 'runs'], ACTS_LABEL[b.acts ?? 'runs'])
    for (const o of OUTCOMES) {
      const label = outcomeLabel(b.type, o)
      step(`${label[0].toUpperCase()}${label.slice(1)} leads to`, title(before, a.next[o]), title(after, b.next[o]))
    }
  }
  return changes
}
