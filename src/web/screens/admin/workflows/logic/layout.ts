// Where each step sits on the canvas. Plain data, no React. The trigger sits
// on top; a step's first outcome (worked, answered, yes) leads straight down,
// its other outcomes lead to the right, as in design/screens/Flow-Build. An
// edge to a step placed elsewhere already (two paths meeting) is drawn as an
// elbow.
import { OUTCOMES, STEP_TYPES, outcomeLabel, type Outcome, type Workflow } from '../../../../../domain/workflows'

/** The trigger's place on the canvas, as a node id. */
export const TRIGGER = '#trigger'

export type Cell = { col: number; row: number }

export type LaidEdge = {
  from: string
  to: string
  outcome: Outcome
  /** "worked", "yes", "no answer"… */
  label: string
  /** down: straight below · right: straight beside · elbow: around a corner (two paths meet, or a step out of the way). */
  shape: 'down' | 'right' | 'elbow'
}

export type Layout = {
  cells: Map<string, Cell>
  edges: LaidEdge[]
  cols: number
  rows: number
}

export function layout(workflow: Workflow): Layout {
  const byId = new Map(workflow.steps.map((s) => [s.id, s]))
  const cells = new Map<string, Cell>([[TRIGGER, { col: 0, row: 0 }]])
  const taken = new Set(['0:0'])
  const free = (c: Cell) => !taken.has(`${c.col}:${c.row}`)
  const put = (id: string, c: Cell) => {
    cells.set(id, c)
    taken.add(`${c.col}:${c.row}`)
  }

  /** The nearest free cell at or below `want`, in its column, or further right. */
  function nearest(want: Cell, rightward: boolean): Cell {
    for (let c = { ...want }; ; ) {
      if (free(c)) return c
      c = rightward ? { col: c.col + 1, row: c.row } : { col: c.col, row: c.row + 1 }
    }
  }

  function place(id: string, want: Cell, rightward: boolean) {
    if (cells.has(id) || !byId.has(id)) return
    put(id, nearest(want, rightward))
    const step = byId.get(id)!
    const at = cells.get(id)!
    const outs = OUTCOMES.filter((o) => step.next[o])
    outs.forEach((o, i) => place(step.next[o]!, i === 0 ? { col: at.col, row: at.row + 1 } : { col: at.col + i, row: at.row }, i !== 0))
  }

  if (workflow.start) place(workflow.start, { col: 0, row: 1 }, false)
  // Steps no path reaches yet: below everything, so they stay in sight.
  const below = Math.max(0, ...[...cells.values()].map((c) => c.row)) + 1
  for (const step of workflow.steps) place(step.id, { col: 0, row: below }, true)

  const edges: LaidEdge[] = []
  if (workflow.start && cells.has(workflow.start)) {
    const start = cells.get(workflow.start)!
    edges.push({ from: TRIGGER, to: workflow.start, outcome: 'worked', label: '', shape: start.col === 0 && start.row === 1 ? 'down' : 'elbow' })
  }
  for (const step of workflow.steps) {
    const from = cells.get(step.id)!
    for (const outcome of OUTCOMES) {
      const to = step.next[outcome]
      if (!to || !cells.has(to) || !(STEP_TYPES[step.type].outcomes as readonly Outcome[]).includes(outcome)) continue
      // Two outcomes into the same step are one edge with both labels.
      const same = edges.find((e) => e.from === step.id && e.to === to)
      if (same) {
        same.label = `${same.label}, ${outcomeLabel(step.type, outcome)}`
        continue
      }
      const target = cells.get(to)!
      const shape = target.col === from.col && target.row === from.row + 1 ? 'down' : target.row === from.row && target.col === from.col + 1 ? 'right' : 'elbow'
      edges.push({ from: step.id, to, outcome, label: outcomeLabel(step.type, outcome), shape })
    }
  }
  const all = [...cells.values()]
  return { cells, edges, cols: Math.max(...all.map((c) => c.col)) + 1, rows: Math.max(...all.map((c) => c.row)) + 1 }
}
