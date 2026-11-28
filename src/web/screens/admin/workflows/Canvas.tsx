import { describeStep, describeTrigger, outcomeLabel, outcomesOf, STEP_TYPES, type Issue, type Workflow } from '../../../../domain/workflows'
import { CanvasGrid, CanvasNode, TagBrand } from '../../../ui'
import { layout, TRIGGER, type Cell, type LaidEdge } from './logic/layout'

const NODE_W = 248
const NODE_H = 120
const COL = NODE_W + 64
const ROW = NODE_H + 32
const PAD = 32

const xOf = (c: Cell) => PAD + c.col * COL
const yOf = (c: Cell) => 24 + c.row * ROW

/** One edge as an SVG path and where its label goes. */
function edgePath(edge: LaidEdge, from: Cell, to: Cell): { d: string; lx: number; ly: number; dashed: boolean } {
  const fx = xOf(from)
  const fy = yOf(from)
  const tx = xOf(to)
  const ty = yOf(to)
  if (edge.shape === 'down') return { d: `M${fx + NODE_W / 2} ${fy + NODE_H} V${ty}`, lx: fx + NODE_W / 2 + 8, ly: fy + NODE_H + 20, dashed: false }
  if (edge.shape === 'right') return { d: `M${fx + NODE_W} ${fy + NODE_H / 2} H${tx}`, lx: fx + NODE_W + 4, ly: fy + NODE_H / 2 - 6, dashed: false }
  // Into the gap beside the source, along it, then into the target's nearer side.
  const sy = fy + NODE_H * 0.72
  const mx = fx + NODE_W + 32
  const ey = ty + NODE_H / 2
  const ex = tx >= mx ? tx : tx + NODE_W
  return { d: `M${fx + NODE_W} ${sy} H${mx} V${ey} H${ex}`, lx: fx + NODE_W + 4, ly: sy - 6, dashed: true }
}

export type CanvasProps = {
  workflow: Workflow
  selected: string | null
  onSelect: (id: string) => void
  /** Steps a proposal of the builder adds or changes: highlighted. */
  touched: Map<string, 'added' | 'changed'>
  issues: Issue[]
}

/**
 * The workflow as a graph (design/screens/Flow-Build): the trigger on top,
 * steps as nodes, outcomes as edges. Each node is a button that opens its
 * settings beside the canvas; the canvas itself changes nothing.
 */
export function Canvas({ workflow, selected, onSelect, touched, issues }: CanvasProps) {
  const { cells, edges, cols, rows } = layout(workflow)
  const width = PAD * 2 + cols * COL
  const height = 48 + rows * ROW
  const issueSteps = new Set(issues.map((i) => i.stepId).filter(Boolean))
  const triggerIssue = issues.some((i) => !i.stepId)

  return (
    <CanvasGrid className="wf-canvas" role="region" aria-label="Canvas">
      <div className="wf-plane" style={{ width, height }}>
        <svg className="wf-edges" width={width} height={height} aria-hidden="true">
          <defs>
            <marker id="wf-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0 L8 4 L0 8 z" />
            </marker>
          </defs>
          {edges.map((edge) => {
            const p = edgePath(edge, cells.get(edge.from)!, cells.get(edge.to)!)
            return (
              <g key={`${edge.from}:${edge.outcome}`}>
                <path d={p.d} className={p.dashed ? 'wf-edge dashed' : 'wf-edge'} markerEnd="url(#wf-arrow)" />
                {edge.label && (
                  <text x={p.lx} y={p.ly} className="wf-edge-label">
                    {edge.label}
                  </text>
                )}
              </g>
            )
          })}
        </svg>

        <ol className="adm-plain" aria-label="Steps">
          <li>
            <CanvasNode
              kind="Trigger"
              kindTone="trigger"
              className={triggerIssue ? 'wf-node-issue' : undefined}
              at={{ left: xOf(cells.get(TRIGGER)!), top: yOf(cells.get(TRIGGER)!), height: NODE_H }}
              selected={selected === TRIGGER}
              onClick={() => onSelect(TRIGGER)}
            >
              <span className="wf-node-title">When it applies</span>
              <span className="t-xs sec wf-ellipsis">{describeTrigger(workflow)}</span>
            </CanvasNode>
          </li>
          {workflow.steps.map((step) => {
            const cell = cells.get(step.id)!
            const spec = STEP_TYPES[step.type]
            const mark = touched.get(step.id)
            const outcomes = outcomesOf(step).map((o) => outcomeLabel(step.type, o))
            return (
              <li key={step.id}>
                <CanvasNode
                  kind={spec.group}
                  kindTone={spec.group === 'Agent' ? 'agent' : undefined}
                  className={`${mark ? 'wf-node-touched' : ''}${issueSteps.has(step.id) ? ' wf-node-issue' : ''}`}
                  at={{ left: xOf(cell), top: yOf(cell), height: NODE_H }}
                  selected={selected === step.id}
                  onClick={() => onSelect(step.id)}
                >
                  {mark && <TagBrand className="wf-node-mark">{mark === 'added' ? 'new' : 'changed'}</TagBrand>}
                  {mark && <span className="ui-vh">Proposed by the builder: </span>}
                  <span className="wf-node-title">{step.title}</span>
                  <span className="t-xs sec wf-ellipsis">{describeStep(step)}</span>
                  {outcomes.length > 0 && <span className="t-xs muted wf-outcomes">{outcomes.join(' · ')}</span>}
                  {issueSteps.has(step.id) && <span className="ui-vh">, needs something before publishing</span>}
                </CanvasNode>
              </li>
            )
          })}
        </ol>
      </div>
    </CanvasGrid>
  )
}
