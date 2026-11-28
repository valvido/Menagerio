import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { BrainEdge, BrainNode } from '../../../domain/playbook'
import { CLASSES, isInferred } from '../../../domain/playbook'
import { Button } from '../../ui'
import { GROUPS, boxAround, groupOf, isLandmark, radiusOf, viewFitting, type Point, type Shape } from './logic/brain'

const SHAPE = Object.fromEntries(GROUPS.map((g) => [g.id, g.shape])) as Record<string, Shape>
/** With this few nodes lit, each one can carry its name without the names piling up. */
const NAME_ALL_LIT_UP_TO = 14

function shapePath(shape: Shape, r: number): string {
  switch (shape) {
    case 'square':
      return `M${-r * 0.9} ${-r * 0.9}h${r * 1.8}v${r * 1.8}h${-r * 1.8}Z`
    case 'diamond':
      return `M0 ${-r * 1.25}L${r * 1.25} 0L0 ${r * 1.25}L${-r * 1.25} 0Z`
    case 'triangle':
      return `M0 ${-r * 1.2}L${r * 1.15} ${r * 0.85}L${-r * 1.15} ${r * 0.85}Z`
    case 'hexagon':
      return `M${r} 0L${r / 2} ${r * 0.87}L${-r / 2} ${r * 0.87}L${-r} 0L${-r / 2} ${-r * 0.87}L${r / 2} ${-r * 0.87}Z`
    default:
      return `M${-r} 0a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0`
  }
}

export type BrainGraphProps = {
  nodes: BrainNode[]
  edges: BrainEdge[]
  positions: Map<string, Point>
  /** The nodes that stay lit; null: all of them. */
  lit: Set<string> | null
  selectedId: string | null
  /** Nodes a finding says to check. */
  flagged: Set<string>
  onSelect: (id: string | null) => void
}

/**
 * The brain as a picture: every node a mark (shape and colour say its group),
 * every link a line. Drag to move, scroll or use the buttons to zoom, click a
 * node to select it. The same selection is reachable without a mouse through
 * the place picker and the lists beside the graph. Give it a `key` that
 * changes with the selection: it then opens zoomed on what is lit.
 */
export function BrainGraph({ nodes, edges, positions, lit, selectedId, flagged, onSelect }: BrainGraphProps) {
  const svgRef = useRef<SVGSVGElement>(null)
  const box = useMemo(() => boxAround(nodes.map((n) => n.id), positions) ?? { x: -100, y: -100, w: 200, h: 200 }, [nodes, positions])
  // Starts zoomed on what is lit. The view above remounts the graph (key) when the selection changes, so this runs per selection.
  const [view, setView] = useState(() => viewFitting(box, lit ? boxAround(lit, positions) : null))
  const [hoverId, setHoverId] = useState<string | null>(null)
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null)

  /** Screen pixels to graph units: the SVG scales its view box to fit. */
  const unitsPerPixel = () => {
    const rect = svgRef.current?.getBoundingClientRect()
    return rect && rect.width > 0 ? Math.max(box.w / rect.width, box.h / rect.height) : 1
  }

  const zoom = (factor: number) => setView((v) => ({ ...v, k: Math.min(6, Math.max(0.5, v.k * factor)) }))

  // React's wheel listener is passive, so the page would scroll while the graph zooms.
  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      zoom(event.deltaY < 0 ? 1.12 : 1 / 1.12)
    }
    svg.addEventListener('wheel', onWheel, { passive: false })
    return () => svg.removeEventListener('wheel', onWheel)
  }, [])

  function onPointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    drag.current = { x: event.clientX, y: event.clientY, moved: false }
  }
  function onPointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    const from = drag.current
    if (!from) return
    const dx = event.clientX - from.x
    const dy = event.clientY - from.y
    if (!from.moved && Math.hypot(dx, dy) < 4) return
    const scale = unitsPerPixel()
    drag.current = { x: event.clientX, y: event.clientY, moved: true }
    setView((v) => ({ ...v, x: v.x + dx * scale, y: v.y + dy * scale }))
  }
  /** A click that was not a drag: on a node it selects it, on the empty graph it clears the selection. */
  function onPointerUp(event: ReactPointerEvent<SVGSVGElement>) {
    const wasDrag = drag.current?.moved
    drag.current = null
    if (wasDrag) return
    const id = (event.target as Element).closest('[data-node]')?.getAttribute('data-node')
    onSelect(id ?? null)
  }

  const cx = box.x + box.w / 2
  const cy = box.y + box.h / 2
  const isLit = (id: string) => !lit || lit.has(id)
  const nameAll = lit !== null && lit.size <= NAME_ALL_LIT_UP_TO
  // Names grow slower than the zoom, so zooming in makes room between them instead of blowing them up.
  const nameSize = 11 / Math.sqrt(view.k)
  const named = (node: BrainNode) => node.id === hoverId || node.id === selectedId || (isLit(node.id) && (nameAll || isLandmark(node.class)))

  return (
    <div className="adm-brain-graph">
      <div className="adm-brain-zoom">
        <Button size="sm" label="Zoom in" onClick={() => zoom(1.3)}>
          +
        </Button>
        <Button size="sm" label="Zoom out" onClick={() => zoom(1 / 1.3)}>
          −
        </Button>
        <Button size="sm" onClick={() => setView({ x: 0, y: 0, k: 1 })}>
          Fit
        </Button>
      </div>
      <svg
        ref={svgRef}
        role="img"
        aria-label={`Knowledge graph: ${nodes.length} entries and ${edges.length} links. Use the place picker and the lists to move through it.`}
        viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => (drag.current = null)}
      >
        <g transform={`translate(${view.x} ${view.y}) translate(${cx} ${cy}) scale(${view.k}) translate(${-cx} ${-cy})`}>
          <g>
            {edges.map((edge) => {
              const a = positions.get(edge.from)
              const b = positions.get(edge.to)
              if (!a || !b) return null
              const on = isLit(edge.from) && isLit(edge.to)
              const kind = isInferred(edge.rel) ? 'inferred' : edge.rel === 'on_topic' || edge.rel === 'handles' || edge.rel === 'serves' ? 'loose' : 'stated'
              return <line key={`${edge.from}|${edge.rel}|${edge.to}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="adm-brain-edge" data-kind={kind} data-dim={!on || undefined} data-lit={(lit && on) || undefined} />
            })}
          </g>
          <g>
            {nodes.map((node) => {
              const p = positions.get(node.id)
              if (!p) return null
              const group = groupOf(node.class)
              const r = radiusOf(node.class)
              return (
                <g
                  key={node.id}
                  data-node={node.id}
                  data-group={group}
                  data-dim={!isLit(node.id) || undefined}
                  className="adm-brain-node"
                  transform={`translate(${p.x} ${p.y})`}
                  onPointerEnter={() => setHoverId(node.id)}
                  onPointerLeave={() => setHoverId((id) => (id === node.id ? null : id))}
                >
                  <title>{`${CLASSES[node.class].label}: ${node.label}`}</title>
                  {/* A hit area larger than the mark, so small nodes are easy to point at. */}
                  <circle r={r + 6} className="adm-brain-hit" />
                  {flagged.has(node.id) && <circle r={r + 4.5} className="adm-brain-flag" />}
                  {node.id === selectedId && <circle r={r + 7} className="adm-brain-selected" />}
                  <path d={shapePath(SHAPE[group], r)} className="adm-brain-mark" data-shape={SHAPE[group]} />
                </g>
              )
            })}
          </g>
          <g className="adm-brain-names" aria-hidden="true">
            {nodes.filter(named).map((node) => {
              const p = positions.get(node.id)
              if (!p) return null
              return (
                <text key={node.id} x={p.x} y={p.y + radiusOf(node.class) + 4 + nameSize} fontSize={isLandmark(node.class) ? nameSize : nameSize * 0.85} data-landmark={isLandmark(node.class) || undefined}>
                  {node.label.length > 34 ? `${node.label.slice(0, 33)}…` : node.label}
                </text>
              )
            })}
          </g>
        </g>
      </svg>
    </div>
  )
}
