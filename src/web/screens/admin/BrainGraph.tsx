// Photorealistic Obsidian Macro 3D Helios Brain for the Playbook:
// matches the exact visual alchemy of Arbio Helios (helios.ts), AgentCircuitCanvas
// (#133) and the 3D Ontology Blueprint — monochrome anodized obsidian, brushed
// silver/platinum micro-terminals, incandescent #DDF299 Helios lime laser waves,
// crimson #FF6B5E conflict flares, pinpoint diffraction stars, tilt-shift DOF
// bokeh, multi-pass optical bloom, and a live 3D WebGL2 Helios orb gliding onto
// the active focus node.
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { BrainEdge, BrainNode } from '../../../domain/playbook'
import { CLASSES, RELATIONS, isInferred } from '../../../domain/playbook'
import { Button, Mono, Orb, Text } from '../../ui'
import { buildDormantHighways, offsetPolyline, type BoardPoint } from './logic/agentCircuit'
import { GROUPS, boxAround, groupOf, isLandmark, radiusOf, viewFitting, type GroupId, type Point, type Shape } from './logic/brain'
import { BRAIN_CAM_2D, BRAIN_CAM_3D, blendMacroCamera, elevationOf, projectBoard3D, projectPoly3D, samplePoly3D, type MacroCamera, type Projected3D, type ProjectedPoly3D } from './logic/macro3d'
import {
  buildEdgeTrace,
  createNeuralField,
  edgeKeyOf,
  matrixGlyphFor,
  selectVisibleLabels,
  stepCamera,
  stepNeuralField,
  triggerBurst,
  type Camera,
  type LabelCandidate,
  type NeuralField,
  type PulseKind,
  type TracePath,
} from './logic/neural'

const SHAPE = Object.fromEntries(GROUPS.map((g) => [g.id, g.shape])) as Record<GroupId, Shape>
const NAME_ALL_LIT_UP_TO = 16
const LOOSE_RELS = new Set(['on_topic', 'handles', 'serves'])
const DORMANT_HIGHWAYS = buildDormantHighways()

/**
 * Restrained architectural spectral rim accents — keeps the board 90%
 * photorealistic obsidian, brushed platinum and Helios #DDF299 lime (like
 * Helios Voice and Agents #133), while giving each ontology group a subtle
 * optical rim signature on close inspection, hover, or focus.
 */
const GROUP_SPECTRAL: Record<GroupId, { rgb: string; hot: string; dimRgb: string }> = {
  place: { rgb: '214, 232, 245', hot: '248, 253, 255', dimRgb: '150, 178, 206' },
  knowledge: { rgb: '234, 212, 188', hot: '255, 248, 238', dimRgb: '188, 152, 126' },
  actor: { rgb: '190, 236, 214', hot: '240, 255, 248', dimRgb: '124, 186, 158' },
  topic: { rgb: '238, 232, 180', hot: '255, 252, 234', dimRgb: '196, 182, 118' },
  equipment: { rgb: '226, 198, 214', hot: '255, 244, 250', dimRgb: '176, 138, 160' },
  guidance: { rgb: '221, 242, 153', hot: '255, 255, 248', dimRgb: '164, 198, 112' },
}

const HELIOS_LIME = { rgb: '221, 242, 153', hot: '255, 255, 248' }
const SILVER_MIST = { rgb: '206, 218, 224', hot: '248, 252, 255' }
const DANGER_PAL = { rgb: '255, 107, 94', hot: '255, 234, 228' }

function traceShape(ctx: CanvasRenderingContext2D, shape: Shape, x: number, y: number, r: number) {
  ctx.beginPath()
  switch (shape) {
    case 'square': {
      const s = r * 0.88
      const rad = Math.min(2.2, s * 0.35)
      if (typeof ctx.roundRect === 'function') ctx.roundRect(x - s, y - s, s * 2, s * 2, rad)
      else ctx.rect(x - s, y - s, s * 2, s * 2)
      break
    }
    case 'diamond': {
      const d = r * 1.22
      ctx.moveTo(x, y - d)
      ctx.lineTo(x + d, y)
      ctx.lineTo(x, y + d)
      ctx.lineTo(x - d, y)
      ctx.closePath()
      break
    }
    case 'triangle': {
      ctx.moveTo(x, y - r * 1.16)
      ctx.lineTo(x + r * 1.1, y + r * 0.84)
      ctx.lineTo(x - r * 1.1, y + r * 0.84)
      ctx.closePath()
      break
    }
    case 'hexagon': {
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i
        const px = x + Math.cos(a) * r * 1.05
        const py = y + Math.sin(a) * r * 1.05
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.closePath()
      break
    }
    default: {
      ctx.arc(x, y, r, 0, Math.PI * 2)
      break
    }
  }
}

function drawRoundedPill(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number) {
  ctx.beginPath()
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, radius)
  else ctx.rect(x, y, w, h)
}

function strokePoly(ctx: CanvasRenderingContext2D, poly: ProjectedPoly3D) {
  const { pts } = poly
  if (pts.length < 2) return
  ctx.beginPath()
  ctx.moveTo(pts[0].x, pts[0].y)
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y)
  ctx.stroke()
}

function drawTerminalRing(
  ctx: CanvasRenderingContext2D,
  bx: number,
  by: number,
  rBoard: number,
  cam: MacroCamera,
  parX: number,
  parY: number,
  W: number,
  H: number,
  stroke: string,
  lineWidth: number,
  fillHole: boolean,
  doubleRing: boolean,
) {
  const c = projectBoard3D(bx, by, 0, cam, parX, parY, W, H)
  const pr = projectBoard3D(bx + rBoard, by, 0, cam, parX, parY, W, H)
  const pd = projectBoard3D(bx, by + rBoard, 0, cam, parX, parY, W, H)
  const rx = Math.max(1.5, Math.hypot(pr.x - c.x, pr.y - c.y))
  const ry = Math.max(1.0, Math.hypot(pd.x - c.x, pd.y - c.y))
  const ang = Math.atan2(pr.y - c.y, pr.x - c.x)

  ctx.save()
  ctx.translate(c.x, c.y)
  ctx.rotate(ang)
  if (fillHole) {
    ctx.fillStyle = 'rgba(7, 8, 10, 0.94)'
    ctx.beginPath()
    ctx.ellipse(0, 0, rx * 0.78, ry * 0.78, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.strokeStyle = stroke
  ctx.lineWidth = lineWidth * Math.max(0.65, Math.min(1.45, c.scale))
  ctx.beginPath()
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2)
  ctx.stroke()
  if (doubleRing) {
    ctx.lineWidth = Math.max(0.55, lineWidth * 0.62 * c.scale)
    ctx.beginPath()
    ctx.ellipse(0, 0, rx * 1.65, ry * 1.65, 0, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()
}

function drawThinLaserWave(
  ctx: CanvasRenderingContext2D,
  poly: ProjectedPoly3D,
  u0: number,
  u1: number,
  pal: { rgb: string; hot: string },
  alpha: number,
  boost: number,
  reverse = false,
) {
  const a = Math.max(0, Math.min(1, u0))
  const b = Math.max(0, Math.min(1, u1))
  if (b - a < 0.004) return
  const steps = 16
  const pts: BoardPoint[] = []
  for (let i = 0; i <= steps; i++) {
    const u = a + ((b - a) * i) / steps
    pts.push(samplePoly3D(poly, reverse ? 1 - u : u))
  }
  const p0 = pts[0]
  const p1 = pts[pts.length - 1]
  const sc = Math.max(0.7, Math.min(1.4, poly.endScale || 1))

  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(pts[0].x, pts[0].y)
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y)

  const gGlow = ctx.createLinearGradient(p0.x, p0.y, p1.x, p1.y)
  gGlow.addColorStop(0, `rgba(${pal.rgb}, 0)`)
  gGlow.addColorStop(0.55, `rgba(${pal.rgb}, ${(0.3 * alpha).toFixed(3)})`)
  gGlow.addColorStop(0.88, `rgba(${pal.rgb}, ${(0.72 * alpha).toFixed(3)})`)
  gGlow.addColorStop(1, `rgba(${pal.rgb}, 0)`)
  ctx.strokeStyle = gGlow
  ctx.lineWidth = (3.6 + boost * 2.4) * sc
  ctx.stroke()

  const gCore = ctx.createLinearGradient(p0.x, p0.y, p1.x, p1.y)
  gCore.addColorStop(0, `rgba(${pal.rgb}, 0)`)
  gCore.addColorStop(0.42, `rgba(${pal.rgb}, ${(0.8 * alpha).toFixed(3)})`)
  gCore.addColorStop(0.86, `rgba(${pal.hot}, ${(0.98 * alpha).toFixed(3)})`)
  gCore.addColorStop(1, `rgba(${pal.rgb}, 0)`)
  ctx.strokeStyle = gCore
  ctx.lineWidth = (1.1 + boost * 0.45) * sc
  ctx.stroke()
  ctx.restore()
}

function drawPinpointStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  pal: { rgb: string; hot: string },
  radius: number,
  core: number,
  spike: number,
  alpha: number,
) {
  ctx.save()
  const g = ctx.createRadialGradient(x, y, 0, x, y, radius)
  g.addColorStop(0, `rgba(${pal.hot}, ${(0.96 * alpha).toFixed(3)})`)
  g.addColorStop(0.22, `rgba(${pal.rgb}, ${(0.62 * alpha).toFixed(3)})`)
  g.addColorStop(0.55, `rgba(${pal.rgb}, ${(0.14 * alpha).toFixed(3)})`)
  g.addColorStop(1, `rgba(${pal.rgb}, 0)`)
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, Math.PI * 2)
  ctx.fill()

  if (spike > 2) {
    const arm = (dx: number, dy: number) => {
      const lg = ctx.createLinearGradient(x - dx, y - dy, x + dx, y + dy)
      lg.addColorStop(0, `rgba(${pal.rgb}, 0)`)
      lg.addColorStop(0.5, `rgba(${pal.hot}, ${(0.9 * alpha).toFixed(3)})`)
      lg.addColorStop(1, `rgba(${pal.rgb}, 0)`)
      ctx.strokeStyle = lg
      ctx.lineWidth = 0.85
      ctx.beginPath()
      ctx.moveTo(x - dx, y - dy)
      ctx.lineTo(x + dx, y + dy)
      ctx.stroke()
    }
    arm(spike, 0)
    arm(0, spike)
  }

  ctx.fillStyle = `rgba(${pal.hot}, ${Math.min(1, alpha).toFixed(3)})`
  ctx.beginPath()
  ctx.arc(x, y, core, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function drawAnamorphic(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, rgb: string, alpha: number) {
  if (alpha < 0.02) return
  const g = ctx.createLinearGradient(x - width, y, x + width, y)
  g.addColorStop(0, `rgba(${rgb}, 0)`)
  g.addColorStop(0.34, `rgba(${rgb}, ${(alpha * 0.24).toFixed(3)})`)
  g.addColorStop(0.5, `rgba(${rgb}, ${alpha.toFixed(3)})`)
  g.addColorStop(0.66, `rgba(${rgb}, ${(alpha * 0.24).toFixed(3)})`)
  g.addColorStop(1, `rgba(${rgb}, 0)`)
  ctx.fillStyle = g
  ctx.fillRect(x - width, y - 2, width * 2, 4)
}

/**
 * Draws a sculpted photorealistic mini-Helios obsidian sphere (matching the
 * lighting model of helios.ts: dark velvet core, internal curved silver-lime
 * volumetric plasma crest, crisp Fresnel limb and subtle upper-left catchlight).
 */
function drawHeliosMiniSphere(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  rimPal: { rgb: string; hot: string },
  exc: number,
  tSec: number,
  phase: number,
) {
  ctx.save()
  // Soft photosphere outer corona
  const coronaR = r * (2.2 + exc * 1.1)
  const corona = ctx.createRadialGradient(x, y, r * 0.55, x, y, coronaR)
  corona.addColorStop(0, `rgba(${rimPal.rgb}, ${(0.28 + exc * 0.36).toFixed(3)})`)
  corona.addColorStop(0.5, `rgba(${HELIOS_LIME.rgb}, ${(0.08 + exc * 0.16).toFixed(3)})`)
  corona.addColorStop(1, 'rgba(221, 242, 153, 0)')
  ctx.fillStyle = corona
  ctx.beginPath()
  ctx.arc(x, y, coronaR, 0, Math.PI * 2)
  ctx.fill()

  // Obsidian 3D sphere body clipped so internal plasma bands stay inside the glass limb
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  const body = ctx.createRadialGradient(x - r * 0.32, y - r * 0.34, r * 0.08, x, y, r)
  body.addColorStop(0, '#26292e')
  body.addColorStop(0.36, '#111216')
  body.addColorStop(0.76, '#050608')
  body.addColorStop(1, `rgba(${rimPal.rgb}, ${(0.72 + exc * 0.25).toFixed(3)})`)
  ctx.fillStyle = body
  ctx.fill()

  ctx.save()
  ctx.clip()
  // Silky internal Helios volumetric smoke/plasma wave ribbon
  const drift = Math.sin(tSec * 0.9 + phase) * r * 0.22
  ctx.beginPath()
  ctx.moveTo(x - r * 1.1, y + drift + r * 0.15)
  ctx.bezierCurveTo(x - r * 0.35, y - r * 0.45 + drift, x + r * 0.35, y + r * 0.55 - drift, x + r * 1.1, y - r * 0.15 - drift)
  ctx.strokeStyle = `rgba(${HELIOS_LIME.rgb}, ${(0.24 + exc * 0.32).toFixed(3)})`
  ctx.lineWidth = Math.max(1.2, r * 0.36)
  ctx.stroke()

  ctx.strokeStyle = `rgba(255, 255, 250, ${(0.34 + exc * 0.35).toFixed(3)})`
  ctx.lineWidth = Math.max(0.7, r * 0.12)
  ctx.stroke()

  // Crisp studio glass catchlight upper-left
  ctx.beginPath()
  ctx.ellipse(x - r * 0.32, y - r * 0.34, r * 0.28, r * 0.14, -0.68, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.36)'
  ctx.fill()
  ctx.restore()

  // Razor Fresnel photosphere rim
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.strokeStyle = `rgba(${rimPal.hot}, ${(0.62 + exc * 0.36).toFixed(3)})`
  ctx.lineWidth = Math.max(1.0, r * 0.12)
  ctx.stroke()
  ctx.restore()
}

function priorityOf(node: BrainNode, selectedId: string | null, hoverId: string | null, hoverNeighbors: Set<string>, flagged: Set<string>): number {
  if (node.id === selectedId) return 100
  if (node.id === hoverId) return 95
  if (hoverNeighbors.has(node.id)) return 75
  if (node.class === 'city') return 65
  if (node.class === 'property') return 55
  if (node.class === 'topic') return 45
  if (node.class === 'unit') return 38
  if (flagged.has(node.id)) return 32
  if (node.class === 'building') return 25
  if (node.class === 'rule' || node.class === 'workflow') return 22
  return 12
}

const shortLabel = (label: string, max = 20) => (label.length > max ? `${label.slice(0, max - 1)}…` : label)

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

type PreparedEdge = {
  edge: BrainEdge
  key: string
  trace: TracePath
  inferred: boolean
  loose: boolean
  fromGroup: GroupId
  toGroup: GroupId
}

type TickerLine = {
  id: number
  from: string
  rel: string
  to: string
  kind: PulseKind
}

export function BrainGraph({ nodes, edges, positions, lit, selectedId, flagged, onSelect }: BrainGraphProps) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const orbWrapRef = useRef<HTMLDivElement>(null)

  const box = useMemo(() => boxAround(nodes.map((n) => n.id), positions, 70) ?? { x: -120, y: -120, w: 240, h: 240 }, [nodes, positions])
  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes])

  const preparedEdges = useMemo<PreparedEdge[]>(() => {
    const list: PreparedEdge[] = []
    for (const edge of edges) {
      const a = positions.get(edge.from)
      const b = positions.get(edge.to)
      const na = nodeById.get(edge.from)
      const nb = nodeById.get(edge.to)
      if (!a || !b || !na || !nb) continue
      const key = edgeKeyOf(edge)
      const inferred = isInferred(edge.rel)
      const loose = LOOSE_RELS.has(edge.rel)
      const mode: 'pcb' | 'organic' = loose || inferred ? 'organic' : 'pcb'
      list.push({
        edge,
        key,
        trace: buildEdgeTrace(a, b, key, mode),
        inferred,
        loose,
        fromGroup: groupOf(na.class),
        toGroup: groupOf(nb.class),
      })
    }
    return list
  }, [edges, positions, nodeById])

  const degreeById = useMemo(() => {
    const counts = new Map<string, number>()
    for (const e of preparedEdges) {
      counts.set(e.edge.from, (counts.get(e.edge.from) ?? 0) + 1)
      counts.set(e.edge.to, (counts.get(e.edge.to) ?? 0) + 1)
    }
    return counts
  }, [preparedEdges])

  /** Highest-connected landmark serves as the resting Helios core when no specific node is selected. */
  const defaultCoreId = useMemo(() => {
    let best: string | null = null
    let bestDeg = -1
    for (const n of nodes) {
      if (n.class !== 'city' && n.class !== 'property') continue
      const d = degreeById.get(n.id) ?? 0
      if (d > bestDeg) {
        bestDeg = d
        best = n.id
      }
    }
    return best ?? nodes[0]?.id ?? null
  }, [nodes, degreeById])

  const [hoverId, setHoverId] = useState<string | null>(null)
  const [streaming, setStreaming] = useState(true)
  const [is3D, setIs3D] = useState(true)
  const [dragging, setDragging] = useState(false)
  const [ticker, setTicker] = useState<TickerLine | null>(null)

  const hoverIdRef = useRef<string | null>(null)
  const selectedIdRef = useRef<string | null>(selectedId)
  const defaultCoreRef = useRef<string | null>(defaultCoreId)
  const litRef = useRef<Set<string> | null>(lit)
  const flaggedRef = useRef<Set<string>>(flagged)
  const streamingRef = useRef<boolean>(streaming)
  const tiltTargetRef = useRef<number>(1)
  const tiltRef = useRef<number>(1)

  const initialCamera = useMemo(() => viewFitting(box, lit ? boxAround(lit, positions, 70) : null), [box, lit, positions])
  const cameraRef = useRef<Camera>({ ...initialCamera })
  const targetCameraRef = useRef<Camera>({ ...initialCamera })
  const sizeRef = useRef<{ w: number; h: number }>({ w: 800, h: 600 })
  const dragRef = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const ptrRef = useRef({ x: 400, y: 300, smoothX: 400, smoothY: 300, active: false })
  const parRef = useRef({ x: 0, y: 0 })
  const orbSmoothRef = useRef<{ x: number; y: number; init: boolean }>({ x: 400, y: 300, init: false })
  const screenHitRef = useRef<Map<string, Projected3D>>(new Map())
  const fieldRef = useRef<NeuralField>(createNeuralField(nodes, edges))

  useEffect(() => {
    hoverIdRef.current = hoverId
  }, [hoverId])
  useEffect(() => {
    selectedIdRef.current = selectedId
  }, [selectedId])
  useEffect(() => {
    defaultCoreRef.current = defaultCoreId
  }, [defaultCoreId])
  useEffect(() => {
    litRef.current = lit
  }, [lit])
  useEffect(() => {
    flaggedRef.current = flagged
  }, [flagged])
  useEffect(() => {
    streamingRef.current = streaming
  }, [streaming])
  useEffect(() => {
    tiltTargetRef.current = is3D ? 1 : 0
  }, [is3D])

  useEffect(() => {
    const field = createNeuralField(nodes, edges)
    fieldRef.current = field
    const currentSelected = selectedIdRef.current
    const seed = currentSelected && field.adj.has(currentSelected) ? currentSelected : (defaultCoreRef.current ?? field.landmarks[0])
    if (seed) triggerBurst(field, seed, { lit: litRef.current, kind: 'focus', hops: 3, maxFanout: 12 })
  }, [nodes, edges])

  useEffect(() => {
    targetCameraRef.current = viewFitting(box, lit ? boxAround(lit, positions, 70) : null)
    if (selectedId) {
      triggerBurst(fieldRef.current, selectedId, {
        lit,
        kind: 'focus',
        energy: 1,
        hops: 3,
        maxFanout: 16,
        stayInLit: Boolean(lit),
      })
    }
  }, [box, lit, positions, selectedId])

  useEffect(() => {
    const syncTicker = () => {
      const top = fieldRef.current.recentEvents[0]
      if (!top) return
      const a = nodeById.get(top.from)
      const b = nodeById.get(top.to)
      if (!a || !b) return
      setTicker((prev) =>
        prev?.id === top.id
          ? prev
          : {
              id: top.id,
              from: shortLabel(a.label, 20),
              rel: RELATIONS[top.rel].label,
              to: shortLabel(b.label, 20),
              kind: top.kind,
            },
      )
    }
    const timer = window.setInterval(syncTicker, 820)
    return () => window.clearInterval(timer)
  }, [nodeById])

  const graphToBoard = (p: Point, cam: Camera): BoardPoint => {
    const cx = box.x + box.w / 2
    const cy = box.y + box.h / 2
    const span = Math.max(box.w, box.h, 1) * 0.5
    return {
      x: (((p.x - cx) * cam.k + cam.x) / span) * 0.92,
      y: (((p.y - cy) * cam.k + cam.y) / span) * 0.84,
    }
  }

  function fireWave() {
    const field = fieldRef.current
    const origin = selectedId && field.adj.has(selectedId) ? selectedId : defaultCoreId
    if (origin && field.adj.has(origin)) {
      triggerBurst(field, origin, { lit, kind: 'focus', energy: 1, hops: 3, maxFanout: 18, stayInLit: Boolean(lit) })
    }
    if (!selectedId) {
      for (const id of field.landmarks.slice(0, 3)) {
        if (id !== origin) triggerBurst(field, id, { lit, kind: 'focus', energy: 0.9, hops: 3, maxFanout: 9 })
      }
    }
  }

  function zoomBy(factor: number) {
    const prev = targetCameraRef.current
    const nextK = Math.min(5.5, Math.max(0.55, prev.k * factor))
    targetCameraRef.current = { ...prev, k: nextK }
  }

  function resetFit() {
    targetCameraRef.current = { x: 0, y: 0, k: 1 }
  }

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      zoomBy(event.deltaY < 0 ? 1.14 : 1 / 1.14)
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })
    return () => canvas.removeEventListener('wheel', onWheel)
  }, [])

  // Main 60fps Photorealistic Obsidian Macro 3D Helios render pipeline.
  useEffect(() => {
    const wrap = wrapRef.current
    const canvas = canvasRef.current
    if (!wrap || !canvas) return
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return

    let mainCtx: CanvasRenderingContext2D | null = null
    try {
      mainCtx = canvas.getContext('2d')
    } catch {
      return
    }
    if (!mainCtx) return

    const sharpC = document.createElement('canvas')
    const sctx = sharpC.getContext('2d')
    const blurC = document.createElement('canvas')
    const bctx = blurC.getContext('2d')
    const mBlurC = document.createElement('canvas')
    const mbctx = mBlurC.getContext('2d')
    const bloomC = document.createElement('canvas')
    const blctx = bloomC.getContext('2d')
    const maskC = document.createElement('canvas')
    const mctx = maskC.getContext('2d')
    if (!sctx || !bctx || !mbctx || !blctx || !mctx) return

    const reducedMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

    let W = 800
    let H = 600
    let dpr = Math.min(2, window.devicePixelRatio || 1)
    let bw = 400
    let bh = 300
    let qw = 224
    let qh = 168

    const resize = () => {
      const rect = wrap.getBoundingClientRect()
      W = Math.max(320, Math.round(rect.width || 800))
      H = Math.max(320, Math.round(rect.height || 600))
      sizeRef.current = { w: W, h: H }
      dpr = Math.min(2, window.devicePixelRatio || 1)

      canvas.width = Math.round(W * dpr)
      canvas.height = Math.round(H * dpr)
      sharpC.width = Math.round(W * dpr)
      sharpC.height = Math.round(H * dpr)

      bw = Math.max(2, Math.round(W * 0.5))
      bh = Math.max(2, Math.round(H * 0.5))
      blurC.width = bw
      blurC.height = bh
      mBlurC.width = bw
      mBlurC.height = bh
      maskC.width = bw
      maskC.height = bh

      qw = Math.max(2, Math.round(W * 0.28))
      qh = Math.max(2, Math.round(H * 0.28))
      bloomC.width = qw
      bloomC.height = qh

      mctx.clearRect(0, 0, bw, bh)
      mctx.save()
      mctx.translate(bw * 0.5, bh * 0.48)
      mctx.rotate(-0.08)
      const span = bh * 1.38
      const g = mctx.createLinearGradient(0, -span * 0.56, 0, span * 0.58)
      g.addColorStop(0.0, 'rgba(255,255,255,0.85)')
      g.addColorStop(0.2, 'rgba(255,255,255,0.36)')
      g.addColorStop(0.35, 'rgba(255,255,255,0)')
      g.addColorStop(0.75, 'rgba(255,255,255,0)')
      g.addColorStop(0.92, 'rgba(255,255,255,0.24)')
      g.addColorStop(1.0, 'rgba(255,255,255,0.44)')
      mctx.fillStyle = g
      mctx.fillRect(-bw, -span, bw * 2, span * 2)
      mctx.restore()
    }

    resize()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null
    ro?.observe(wrap)

    let rafId = 0
    let lastTs = performance.now()

    const renderFrame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000))
      lastTs = now
      const tSec = now / 1000
      const timeBucket = Math.floor(tSec * 5)

      const ptr = ptrRef.current
      const lf = reducedMotion ? 0.35 : 1 - Math.exp(-8.5 * dt)
      ptr.smoothX += (ptr.x - ptr.smoothX) * lf
      ptr.smoothY += (ptr.y - ptr.smoothY) * lf

      const tpx = reducedMotion || !ptr.active ? 0 : (ptr.smoothX / Math.max(1, W) - 0.5) * 2
      const tpy = reducedMotion || !ptr.active ? 0 : (ptr.smoothY / Math.max(1, H) - 0.5) * 2
      const pr = 1 - Math.exp(-4.5 * dt)
      parRef.current.x += (tpx - parRef.current.x) * pr
      parRef.current.y += (tpy - parRef.current.y) * pr

      if (reducedMotion) {
        cameraRef.current = { ...targetCameraRef.current }
        tiltRef.current = tiltTargetRef.current
      } else {
        cameraRef.current = stepCamera(cameraRef.current, targetCameraRef.current, dt, 8.2).camera
        tiltRef.current += (tiltTargetRef.current - tiltRef.current) * (1 - Math.exp(-7 * dt))
        stepNeuralField(fieldRef.current, dt, {
          lit: litRef.current,
          flagged: flaggedRef.current,
          ambient: streamingRef.current,
        })
      }

      const tilt = tiltRef.current
      const macroCam = blendMacroCamera(BRAIN_CAM_2D, BRAIN_CAM_3D, tilt)
      const parX = parRef.current.x * tilt
      const parY = parRef.current.y * tilt
      const cam = cameraRef.current
      const curLit = litRef.current
      const curSelected = selectedIdRef.current
      const curHover = hoverIdRef.current
      const curFlagged = flaggedRef.current
      const field = fieldRef.current
      const isLit = (id: string) => !curLit || curLit.has(id)

      const hoverNeighbors = new Set<string>()
      if (curHover) {
        for (const inc of field.adj.get(curHover) ?? []) hoverNeighbors.add(inc.other)
      }

      // Compute board coordinates + 3D projected surface pad & elevated node positions.
      const boardCoords = new Map<string, BoardPoint>()
      const padProj = new Map<string, Projected3D>()
      const topProj = new Map<string, Projected3D>()

      for (const node of nodes) {
        const gp = positions.get(node.id)
        if (!gp) continue
        const bp = graphToBoard(gp, cam)
        boardCoords.set(node.id, bp)
        padProj.set(node.id, projectBoard3D(bp.x, bp.y, 0, macroCam, parX, parY, W, H))
        const active = node.id === curSelected || node.id === curHover
        const z = elevationOf(node.class, active) * tilt
        topProj.set(node.id, projectBoard3D(bp.x, bp.y, z, macroCam, parX, parY, W, H))
      }
      screenHitRef.current = topProj

      // Smoothly glide the real live WebGL2 Helios <Orb /> directly onto the selected node (or primary focal core).
      const orbAnchorId = curSelected ?? defaultCoreRef.current
      const orbTarget = orbAnchorId ? topProj.get(orbAnchorId) : null
      if (orbWrapRef.current) {
        if (orbTarget && orbTarget.x > -40 && orbTarget.x < W + 40 && orbTarget.y > -40 && orbTarget.y < H + 40) {
          if (!orbSmoothRef.current.init || reducedMotion) {
            orbSmoothRef.current = { x: orbTarget.x, y: orbTarget.y, init: true }
          } else {
            const orbLerp = 1 - Math.exp(-10 * dt)
            orbSmoothRef.current.x += (orbTarget.x - orbSmoothRef.current.x) * orbLerp
            orbSmoothRef.current.y += (orbTarget.y - orbSmoothRef.current.y) * orbLerp
          }
          const orbScale = curSelected ? Math.max(0.85, Math.min(1.25, orbTarget.scale)) : Math.max(0.72, Math.min(1.05, orbTarget.scale * 0.9))
          orbWrapRef.current.style.opacity = '1'
          orbWrapRef.current.style.transform = `translate(${orbSmoothRef.current.x.toFixed(1)}px, ${orbSmoothRef.current.y.toFixed(1)}px) translate(-50%, -50%) scale(${orbScale.toFixed(3)})`
        } else {
          orbWrapRef.current.style.opacity = '0'
        }
      }

      // ---- PASS 1: SHARP PHOTOREALISTIC OBSIDIAN 3D SCENE ON sharpC ----------
      sctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      sctx.clearRect(0, 0, W, H)

      // 1a. Cursor-following #DDF299 obsidian lantern.
      const mx = ptr.smoothX
      const my = ptr.smoothY
      const ptrA = ptr.active ? 1 : 0.22
      const lantern = sctx.createRadialGradient(mx, my, 0, mx, my, 290)
      lantern.addColorStop(0, `rgba(221, 242, 153, ${(0.10 * ptrA).toFixed(3)})`)
      lantern.addColorStop(0.45, `rgba(221, 242, 153, ${(0.03 * ptrA).toFixed(3)})`)
      lantern.addColorStop(1, 'rgba(221, 242, 153, 0)')
      sctx.fillStyle = lantern
      sctx.fillRect(0, 0, W, H)

      // 1b. Dormant monochrome octilinear 0°/45°/90° PCB substrate highways.
      sctx.lineCap = 'round'
      sctx.lineJoin = 'miter'
      sctx.miterLimit = 4
      for (const bg of DORMANT_HIGHWAYS) {
        const poly = projectPoly3D(bg.pts, macroCam, parX, parY, W, H)
        sctx.strokeStyle = `rgba(255, 255, 255, ${(bg.alpha * 0.85).toFixed(3)})`
        sctx.lineWidth = 0.72 * Math.max(0.65, Math.min(1.25, poly.endScale))
        strokePoly(sctx, poly)
      }

      // Pre-project all traces once per frame.
      const projEdgeMap = new Map<string, { item: PreparedEdge; poly: ProjectedPoly3D }>()
      for (const item of preparedEdges) {
        const boardPts = item.trace.points.map((pt) => graphToBoard(pt, cam))
        projEdgeMap.set(item.key, { item, poly: projectPoly3D(boardPts, macroCam, parX, parY, W, H) })
      }

      // 1c. Subtle stipple-matrix micro-shimmer ONLY right around firing laser impulses.
      const hotspots: { x: number; y: number; r: number; e: number; fault: boolean }[] = []
      if (!reducedMotion) {
        for (const pulse of field.pulses) {
          if (pulse.delay > 0) continue
          const entry = projEdgeMap.get(pulse.edgeKey)
          if (!entry) continue
          const rev = entry.item.edge.from !== pulse.from
          const pt = samplePoly3D(entry.poly, rev ? 1 - pulse.t : pulse.t)
          hotspots.push({ x: pt.x, y: pt.y, r: pulse.kind === 'focus' ? 76 : 54, e: pulse.energy, fault: pulse.kind === 'conflict' })
          if (hotspots.length >= 16) break
        }
      }
      if (orbAnchorId) {
        const sp = padProj.get(orbAnchorId)
        if (sp) hotspots.push({ x: sp.x, y: sp.y, r: 118, e: 0.65, fault: false })
      }

      if (hotspots.length > 0) {
        const cell = 24
        sctx.font = '500 9px "Geist Mono", ui-monospace, monospace'
        sctx.textAlign = 'center'
        sctx.textBaseline = 'middle'
        const drawnCells = new Set<number>()
        for (const hs of hotspots) {
          const c0 = Math.floor((hs.x - hs.r) / cell)
          const c1 = Math.ceil((hs.x + hs.r) / cell)
          const r0 = Math.floor((hs.y - hs.r) / cell)
          const r1 = Math.ceil((hs.y + hs.r) / cell)
          for (let row = r0; row <= r1; row++) {
            const gy = row * cell
            if (gy < 8 || gy > H - 8) continue
            for (let col = c0; col <= c1; col++) {
              const gx = col * cell
              if (gx < 8 || gx > W - 8) continue
              const keyCell = (row + 500) * 4096 + (col + 500)
              if (drawnCells.has(keyCell)) continue
              const d = Math.hypot(gx - hs.x, gy - hs.y)
              if (d >= hs.r) continue
              const e = (1 - d / hs.r) * hs.e
              if (e < 0.2) continue
              drawnCells.add(keyCell)
              const glyph = matrixGlyphFor(col, row, e, timeBucket, hs.fault)
              const rgb = hs.fault ? DANGER_PAL.rgb : e > 0.48 ? HELIOS_LIME.rgb : SILVER_MIST.rgb
              sctx.fillStyle = `rgba(${rgb}, ${Math.min(0.42, e * 0.48).toFixed(3)})`
              sctx.fillText(glyph, gx, gy)
            }
          }
        }
      }

      // 1d. Soft Helios board light pool directly beneath the live WebGL2 orb anchor & key hubs.
      if (orbAnchorId) {
        const pad = padProj.get(orbAnchorId)
        if (pad) {
          const poolR = (curSelected ? 175 : 145) * Math.max(0.75, Math.min(1.4, pad.scale))
          const pool = sctx.createRadialGradient(pad.x, pad.y, 8, pad.x, pad.y, poolR)
          pool.addColorStop(0, `rgba(221, 242, 153, ${curSelected ? '0.24' : '0.17'})`)
          pool.addColorStop(0.45, 'rgba(221, 242, 153, 0.045)')
          pool.addColorStop(1, 'rgba(221, 242, 153, 0)')
          sctx.fillStyle = pool
          sctx.beginPath()
          sctx.arc(pad.x, pad.y, poolR, 0, Math.PI * 2)
          sctx.fill()
        }
      }

      // 1e. Photorealistic monochrome silver-obsidian & Helios lime PCB traces.
      for (const { item, poly } of projEdgeMap.values()) {
        const bothLit = isLit(item.edge.from) && isLit(item.edge.to)
        const touchesHover = curHover !== null && (item.edge.from === curHover || item.edge.to === curHover)
        const touchesSelected = curSelected !== null && (item.edge.from === curSelected || item.edge.to === curSelected)
        const sc = Math.max(0.68, Math.min(1.4, poly.endScale))

        if (item.inferred) {
          const alpha = bothLit ? (touchesHover || touchesSelected ? 0.96 : 0.72) : 0.08
          if (bothLit) {
            sctx.strokeStyle = `rgba(${DANGER_PAL.rgb}, ${(alpha * 0.28).toFixed(3)})`
            sctx.lineWidth = 3.8 * sc
            strokePoly(sctx, poly)
          }
          sctx.save()
          sctx.setLineDash([5, 4])
          if (!reducedMotion) sctx.lineDashOffset = -tSec * 20
          sctx.strokeStyle = `rgba(${DANGER_PAL.rgb}, ${alpha.toFixed(3)})`
          sctx.lineWidth = (touchesHover || touchesSelected ? 1.5 : 1.1) * sc
          strokePoly(sctx, poly)
          sctx.restore()
          continue
        }

        if (!bothLit) {
          sctx.strokeStyle = 'rgba(255, 255, 255, 0.028)'
          sctx.lineWidth = 0.7 * sc
          strokePoly(sctx, poly)
          continue
        }

        const boost = touchesSelected || touchesHover ? 1 : 0
        const edgeGlow = reducedMotion ? 0 : (field.edgeExcitation.get(item.key) ?? 0)
        const tracePal = boost > 0 || edgeGlow > 0.1 || curLit !== null ? HELIOS_LIME : SILVER_MIST

        // Parallel differential-pair companion hairline on primary PCB traces.
        if (item.trace.kind === 'pcb' && (boost > 0 || edgeGlow > 0.15 || curLit !== null || item.edge.rel === 'part_of')) {
          const boardPts = item.trace.points.map((pt) => graphToBoard(pt, cam))
          const compPoly = projectPoly3D(offsetPolyline(boardPts, 0.0065), macroCam, parX, parY, W, H)
          sctx.strokeStyle = `rgba(${tracePal.rgb}, ${(boost > 0 ? 0.34 : 0.12 + edgeGlow * 0.28).toFixed(3)})`
          sctx.lineWidth = 0.65 * sc
          strokePoly(sctx, compPoly)
        }

        if (boost > 0 || edgeGlow > 0.08) {
          const energy = Math.max(boost, edgeGlow)
          sctx.strokeStyle = `rgba(${HELIOS_LIME.rgb}, ${(0.24 * energy).toFixed(3)})`
          sctx.lineWidth = (2.6 + energy * 1.4) * sc
          strokePoly(sctx, poly)
          sctx.strokeStyle = `rgba(${HELIOS_LIME.rgb}, ${(0.28 + energy * 0.58).toFixed(3)})`
          sctx.lineWidth = (0.95 + energy * 0.35) * sc
          strokePoly(sctx, poly)
        } else if (item.loose) {
          sctx.strokeStyle = curLit ? 'rgba(221, 242, 153, 0.16)' : 'rgba(210, 222, 230, 0.06)'
          sctx.lineWidth = 0.72 * sc
          strokePoly(sctx, poly)
        } else {
          sctx.strokeStyle = curLit ? 'rgba(221, 242, 153, 0.38)' : 'rgba(214, 226, 232, 0.18)'
          sctx.lineWidth = (curLit ? 1.05 : 0.85) * sc
          strokePoly(sctx, poly)
        }
      }

      // 1f. Incandescent Helios-Lime & Crimson Laser Waves ("Neurons Firing").
      if (!reducedMotion && field.pulses.length > 0) {
        for (const pulse of field.pulses) {
          if (pulse.delay > 0) continue
          const entry = projEdgeMap.get(pulse.edgeKey)
          if (!entry) continue
          const rev = entry.item.edge.from !== pulse.from
          const bothLit = isLit(pulse.from) && isLit(pulse.to)
          const dimMult = bothLit ? 1 : 0.15
          const pal = pulse.kind === 'conflict' ? DANGER_PAL : pulse.kind === 'focus' ? HELIOS_LIME : { rgb: '221, 242, 153', hot: '255, 255, 248' }

          const span = pulse.kind === 'focus' ? 0.3 : 0.23
          drawThinLaserWave(sctx, entry.poly, pulse.t - span, pulse.t, pal, pulse.energy * dimMult, pulse.kind === 'focus' ? 0.85 : 0.35, rev)

          const head = samplePoly3D(entry.poly, rev ? 1 - pulse.t : pulse.t)
          const sc = Math.max(0.7, Math.min(1.4, entry.poly.endScale))
          drawPinpointStar(
            sctx,
            head.x,
            head.y,
            pal,
            (pulse.kind === 'focus' ? 17 : 12) * sc,
            (pulse.kind === 'focus' ? 2.1 : 1.55) * sc,
            (pulse.kind === 'focus' ? 10 : 6) * sc,
            pulse.energy * dimMult,
          )
          if (pulse.energy > 0.6 && bothLit) {
            drawAnamorphic(sctx, head.x, head.y, (pulse.kind === 'conflict' ? 54 : 42) * sc, pal.rgb, 0.22 * pulse.energy)
          }
        }
      }

      // 1g. Expanding 3D elliptical Helios sonar ripples on the silicon plane.
      if (!reducedMotion && field.ripples.length > 0) {
        for (const ripple of field.ripples) {
          const bp = boardCoords.get(ripple.nodeId)
          if (!bp) continue
          const pal = ripple.kind === 'conflict' ? DANGER_PAL : HELIOS_LIME
          const alpha = (1 - ripple.t) * (1 - ripple.t) * ripple.energy * (isLit(ripple.nodeId) ? 0.62 : 0.1)
          drawTerminalRing(sctx, bp.x, bp.y, 0.016 + ripple.t * (ripple.kind === 'focus' ? 0.082 : 0.052), macroCam, parX, parY, W, H, `rgba(${pal.rgb}, ${alpha.toFixed(3)})`, 1.05, false, false)
        }
      }

      // 1h. 3D Depth-Sorted Photorealistic Obsidian Nodes (back-to-front painter's order).
      const orderedNodes = [...nodes]
        .map((node, idx) => ({ node, idx, pad: padProj.get(node.id), top: topProj.get(node.id), bp: boardCoords.get(node.id) }))
        .filter((x): x is { node: BrainNode; idx: number; pad: Projected3D; top: Projected3D; bp: BoardPoint } => Boolean(x.pad && x.top && x.bp))
        .sort((a, b) => b.top.depth - a.top.depth)

      for (const { node, idx, pad, top, bp } of orderedNodes) {
        const group = groupOf(node.class)
        const spectral = GROUP_SPECTRAL[group]
        const litNode = isLit(node.id)
        const isSel = node.id === curSelected
        const isOrbHost = node.id === orbAnchorId
        const isHov = node.id === curHover
        const isFlag = curFlagged.has(node.id)
        const landmark = isLandmark(node.class)
        const exc = reducedMotion ? 0 : (field.excitation.get(node.id) ?? 0)
        const sc = Math.max(0.62, Math.min(1.55, top.scale))

        sctx.save()
        if (!litNode && !isHov) sctx.globalAlpha = 0.14

        // Perspective-projected machined elliptical terminal ring on the z=0 obsidian plane.
        if (landmark || isSel || isHov || isFlag || isOrbHost || exc > 0.2) {
          const padR = isOrbHost ? 0.04 : node.class === 'city' ? 0.028 : landmark ? 0.019 : 0.013
          const ringPal = isOrbHost || isSel ? HELIOS_LIME : isFlag ? DANGER_PAL : exc > 0.35 ? HELIOS_LIME : spectral
          drawTerminalRing(
            sctx,
            bp.x,
            bp.y,
            padR,
            macroCam,
            parX,
            parY,
            W,
            H,
            `rgba(${ringPal.rgb}, ${(isSel || isHov || isOrbHost ? 0.9 : 0.48).toFixed(3)})`,
            isOrbHost || isSel ? 1.35 : 0.95,
            true,
            isOrbHost || isSel || isFlag,
          )
        }

        // Expanding perspective-projected acoustic sonar rings on the Helios orb anchor & flagged conflicts.
        if (isOrbHost && !reducedMotion) {
          const w1 = (tSec * 0.54) % 1
          const w2 = (tSec * 0.54 + 0.5) % 1
          for (const wave of [w1, w2]) {
            const wa = Math.pow(1 - wave, 1.55) * (curSelected ? 0.62 : 0.38)
            drawTerminalRing(sctx, bp.x, bp.y, 0.038 + wave * 0.095, macroCam, parX, parY, W, H, `rgba(${HELIOS_LIME.rgb}, ${wa.toFixed(3)})`, 1.0, false, false)
          }
        } else if (isFlag && litNode && !reducedMotion) {
          const pu = 0.5 + 0.5 * Math.sin(tSec * 3.6 + bp.x * 8)
          drawTerminalRing(sctx, bp.x, bp.y, 0.022 + pu * 0.036, macroCam, parX, parY, W, H, `rgba(${DANGER_PAL.rgb}, ${(0.62 - pu * 0.38).toFixed(3)})`, 1.1, false, false)
        }

        // Delicate vertical optical filament rising from the z=0 machined pad to the elevated 3D node.
        const liftPx = Math.hypot(top.x - pad.x, top.y - pad.y)
        if (liftPx > 2.5) {
          const stemPal = isOrbHost || isSel || exc > 0.3 ? HELIOS_LIME : SILVER_MIST
          const stemGrad = sctx.createLinearGradient(pad.x, pad.y, top.x, top.y)
          stemGrad.addColorStop(0, `rgba(${stemPal.rgb}, ${(isOrbHost ? 0.65 : 0.42).toFixed(3)})`)
          stemGrad.addColorStop(1, `rgba(${stemPal.hot}, 0.16)`)
          sctx.strokeStyle = stemGrad
          sctx.lineWidth = (isOrbHost ? 1.25 : 0.8) * sc
          sctx.beginPath()
          sctx.moveTo(pad.x, pad.y)
          sctx.lineTo(top.x, top.y)
          sctx.stroke()
        }

        // The live WebGL2 Helios <Orb /> renders directly over `orbAnchorId`, so draw its floor flare only.
        if (isOrbHost) {
          drawAnamorphic(sctx, pad.x, pad.y, 88 * sc, HELIOS_LIME.rgb, 0.24)
          sctx.restore()
          continue
        }

        const r = radiusOf(node.class) * sc * (isHov ? 1.22 : 1 + exc * 0.24) * 0.88
        const shape = SHAPE[group]

        // Soft Helios floor light pool whenever a neuron arrives and excites a node!
        if (exc > 0.18 && litNode) {
          const hitPoolR = (28 + exc * 34) * sc
          const hitPal = isFlag ? DANGER_PAL : HELIOS_LIME
          const hitPool = sctx.createRadialGradient(pad.x, pad.y, 2, pad.x, pad.y, hitPoolR)
          hitPool.addColorStop(0, `rgba(${hitPal.rgb}, ${(exc * 0.26).toFixed(3)})`)
          hitPool.addColorStop(1, `rgba(${hitPal.rgb}, 0)`)
          sctx.fillStyle = hitPool
          sctx.beginPath()
          sctx.arc(pad.x, pad.y, hitPoolR, 0, Math.PI * 2)
          sctx.fill()
        }

        // Major landmarks (cities, properties, buildings, units): sculpted mini-Helios obsidian spheres!
        if (shape === 'circle' && landmark) {
          const rimPal = exc > 0.35 || isHov ? HELIOS_LIME : { rgb: spectral.rgb, hot: spectral.hot }
          drawHeliosMiniSphere(sctx, top.x, top.y, r, rimPal, Math.max(exc, isHov ? 0.7 : 0), tSec, idx * 0.7)
          if (exc > 0.35 || isHov) {
            drawPinpointStar(sctx, top.x, top.y, HELIOS_LIME, 18 * sc, 1.9 * sc, 9 * sc, Math.max(exc, 0.85))
            if (isHov) drawAnamorphic(sctx, top.x, top.y, 52 * sc, HELIOS_LIME.rgb, 0.24)
          }
        } else {
          // Satellite nodes: dark anodized obsidian micro-components with razor metallic rims & pinpoint optical star cores!
          traceShape(sctx, shape, top.x, top.y, r)
          const activePal = isFlag ? DANGER_PAL : exc > 0.25 || isHov ? HELIOS_LIME : { rgb: spectral.dimRgb, hot: spectral.hot }

          if (shape === 'ring') {
            sctx.fillStyle = 'rgba(8, 9, 12, 0.92)'
            sctx.fill()
            sctx.lineWidth = Math.max(1.5, r * 0.22)
            sctx.strokeStyle = `rgba(${activePal.rgb}, ${(isHov || exc > 0.2 ? 0.95 : 0.65).toFixed(3)})`
            sctx.stroke()
          } else {
            const body = sctx.createLinearGradient(top.x - r, top.y - r, top.x + r, top.y + r)
            body.addColorStop(0, '#2a2d33')
            body.addColorStop(0.5, '#121418')
            body.addColorStop(1, '#07080a')
            sctx.fillStyle = body
            sctx.fill()
            sctx.lineWidth = isHov || exc > 0.25 || isFlag ? 1.35 : 0.95
            sctx.strokeStyle = `rgba(${activePal.rgb}, ${(isHov || exc > 0.25 || isFlag ? 0.95 : 0.56).toFixed(3)})`
            sctx.stroke()
          }

          // Subtle pinpoint star core inside every illuminated / excited / flagged micro-node!
          if (isFlag && litNode) {
            drawPinpointStar(sctx, top.x, top.y, DANGER_PAL, 18 * sc, 2.0 * sc, 9.5 * sc, 0.95)
            drawAnamorphic(sctx, top.x, top.y, 50 * sc, DANGER_PAL.rgb, 0.28)
          } else if (exc > 0.2 || isHov) {
            drawPinpointStar(sctx, top.x, top.y, HELIOS_LIME, (isHov ? 20 : 15) * sc, (isHov ? 2.1 : 1.7) * sc, (isHov ? 10 : 7) * sc, Math.max(exc, 0.88))
            if (isHov) drawAnamorphic(sctx, top.x, top.y, 46 * sc, HELIOS_LIME.rgb, 0.24)
          } else if (litNode) {
            // Whisper-tiny machined optical glint at the center of resting obsidian micro-nodes.
            sctx.fillStyle = `rgba(${spectral.hot}, 0.58)`
            sctx.beginPath()
            sctx.arc(top.x, top.y, Math.max(1.1, r * 0.24), 0, Math.PI * 2)
            sctx.fill()
          }
        }

        sctx.restore()
      }

      // ---- PASS 2 & 3: OPTICAL TILT-SHIFT DOF BOKEH + PHYSICAL BLOOM ---------
      if (tilt > 0.15) {
        bctx.clearRect(0, 0, bw, bh)
        bctx.filter = `blur(${(3.8 * tilt).toFixed(1)}px)`
        bctx.drawImage(sharpC, 0, 0, bw, bh)
        bctx.filter = 'none'

        mbctx.clearRect(0, 0, bw, bh)
        mbctx.globalCompositeOperation = 'source-over'
        mbctx.drawImage(blurC, 0, 0)
        mbctx.globalCompositeOperation = 'destination-in'
        mbctx.drawImage(maskC, 0, 0)
        mbctx.globalCompositeOperation = 'source-over'
      }

      blctx.clearRect(0, 0, qw, qh)
      blctx.filter = 'blur(8px)'
      blctx.drawImage(sharpC, 0, 0, qw, qh)
      blctx.filter = 'none'

      mainCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
      mainCtx.clearRect(0, 0, W, H)
      mainCtx.drawImage(sharpC, 0, 0, W, H)
      if (tilt > 0.15) mainCtx.drawImage(mBlurC, 0, 0, W, H)
      mainCtx.save()
      mainCtx.globalCompositeOperation = 'lighter'
      mainCtx.globalAlpha = 0.44
      mainCtx.drawImage(bloomC, 0, 0, W, H)
      mainCtx.restore()

      // ---- PASS 4: RAZOR-SHARP FROSTED OBSIDIAN GLASS LABELS -----------------
      const nameAll = curLit !== null && curLit.size <= NAME_ALL_LIT_UP_TO
      const candidates: (LabelCandidate & { node: BrainNode; text: string; prominent: boolean })[] = []

      for (const node of nodes) {
        const sp = topProj.get(node.id)
        if (!sp) continue
        if (sp.x < -70 || sp.x > W + 70 || sp.y < -30 || sp.y > H + 30) continue

        const isSel = node.id === curSelected
        const isHov = node.id === curHover
        const isOrb = node.id === orbAnchorId
        const isNearHov = hoverNeighbors.has(node.id)
        const shouldConsider = isSel || isHov || isOrb || isNearHov || (isLit(node.id) && (nameAll || isLandmark(node.class) || cam.k >= 2.1))
        if (!shouldConsider) continue

        const clipped = node.label.length > 28 ? `${node.label.slice(0, 27)}…` : node.label
        const prominent = isSel || isHov || isOrb || node.class === 'city' || node.class === 'property'
        const fontSize = prominent ? 11.5 : 10.5
        mainCtx.font = `${prominent ? 600 : 500} ${fontSize}px Inter, system-ui, sans-serif`
        const textW = mainCtx.measureText(clipped).width
        const pillW = textW + (prominent ? 18 : 12)
        const pillH = fontSize + 8
        const nr = isOrb ? 26 : radiusOf(node.class) * Math.max(0.65, Math.min(1.4, sp.scale))

        candidates.push({
          id: node.id,
          node,
          text: clipped,
          prominent,
          x: sp.x,
          y: sp.y + nr + pillH * 0.5 + 8,
          width: pillW,
          height: pillH,
          priority: priorityOf(node, curSelected, curHover, hoverNeighbors, curFlagged),
          pinned: isSel || isHov || isOrb,
        })
      }

      const visibleLabels = selectVisibleLabels(candidates, 5)
      mainCtx.textAlign = 'center'
      mainCtx.textBaseline = 'middle'

      for (const item of visibleLabels) {
        const isSel = item.id === curSelected
        const isHov = item.id === curHover
        const isOrb = item.id === orbAnchorId
        const fontSize = item.prominent ? 11.5 : 10.5
        mainCtx.font = `${item.prominent ? 600 : 500} ${fontSize}px Inter, system-ui, sans-serif`

        if (item.prominent) {
          drawRoundedPill(mainCtx, item.x - item.width / 2, item.y - item.height / 2, item.width, item.height, 999)
          mainCtx.fillStyle = 'rgba(12, 13, 16, 0.86)'
          mainCtx.fill()
          mainCtx.lineWidth = isSel || isOrb ? 1.2 : 0.85
          mainCtx.strokeStyle = isSel || isOrb ? 'rgba(221, 242, 153, 0.82)' : isHov ? 'rgba(221, 242, 153, 0.55)' : 'rgba(255, 255, 255, 0.13)'
          mainCtx.stroke()
          mainCtx.fillStyle = isSel || isOrb ? '#f7ffe5' : '#f2f4f7'
          mainCtx.fillText(item.text, item.x, item.y + 0.5)
        } else {
          mainCtx.lineWidth = 3.2
          mainCtx.lineJoin = 'round'
          mainCtx.strokeStyle = 'rgba(9, 10, 12, 0.92)'
          mainCtx.strokeText(item.text, item.x, item.y)
          mainCtx.fillStyle = isLandmark(item.node.class) ? 'rgba(232, 236, 242, 0.88)' : 'rgba(176, 182, 190, 0.82)'
          mainCtx.fillText(item.text, item.x, item.y)
        }
      }

      rafId = requestAnimationFrame(renderFrame)
    }

    rafId = requestAnimationFrame(renderFrame)
    return () => {
      cancelAnimationFrame(rafId)
      ro?.disconnect()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, preparedEdges, positions, box, nodeById])

  function hitTest(clientX: number, clientY: number): BrainNode | null {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    const mx = clientX - rect.left
    const my = clientY - rect.top
    const projected = screenHitRef.current

    let best: BrainNode | null = null
    let bestDist = Infinity
    for (const node of nodes) {
      const sp = projected.get(node.id)
      if (!sp) continue
      const hitR = Math.max(radiusOf(node.class) * sp.scale + 8, 15)
      const d = Math.hypot(mx - sp.x, my - sp.y)
      if (d <= hitR && d < bestDist) {
        best = node
        bestDist = d
      }
    }
    return best
  }

  function onPointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    event.currentTarget.setPointerCapture?.(event.pointerId)
    dragRef.current = { x: event.clientX, y: event.clientY, moved: false }
  }

  function onPointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    ptrRef.current.x = event.clientX - rect.left
    ptrRef.current.y = event.clientY - rect.top
    ptrRef.current.active = true

    const from = dragRef.current
    if (from) {
      const dx = event.clientX - from.x
      const dy = event.clientY - from.y
      if (!from.moved && Math.hypot(dx, dy) < 4) return
      const span = Math.max(box.w, box.h, 1) * 0.5
      const { w, h } = sizeRef.current
      const pxToWorld = span / (Math.min(w, h) * 0.62)
      dragRef.current = { x: event.clientX, y: event.clientY, moved: true }
      if (!dragging) setDragging(true)
      const next = {
        ...cameraRef.current,
        x: cameraRef.current.x + dx * pxToWorld,
        y: cameraRef.current.y + dy * pxToWorld,
      }
      cameraRef.current = next
      targetCameraRef.current = next
      return
    }

    const hit = hitTest(event.clientX, event.clientY)
    const nextHover = hit?.id ?? null
    if (nextHover !== hoverIdRef.current) {
      setHoverId(nextHover)
      if (nextHover) {
        triggerBurst(fieldRef.current, nextHover, {
          lit: litRef.current,
          kind: 'thought',
          energy: 0.85,
          hops: 1,
          maxFanout: 8,
        })
      }
    }
  }

  function onPointerUp(event: ReactPointerEvent<HTMLCanvasElement>) {
    const wasDrag = dragRef.current?.moved
    dragRef.current = null
    if (dragging) setDragging(false)
    if (wasDrag) return
    const hit = hitTest(event.clientX, event.clientY)
    if (hit) {
      triggerBurst(fieldRef.current, hit.id, {
        lit: litRef.current,
        kind: 'focus',
        energy: 1,
        hops: 3,
        maxFanout: 16,
      })
    }
    onSelect(hit?.id ?? null)
  }

  const hoveredNode = hoverId ? nodeById.get(hoverId) ?? null : null
  const hoveredLinks = hoverId ? degreeById.get(hoverId) ?? 0 : 0
  const hoveredGroup = hoveredNode ? groupOf(hoveredNode.class) : null

  return (
    <div ref={wrapRef} className="adm-brain-graph" data-dragging={dragging || undefined} data-hovering={Boolean(hoveredNode) || undefined}>
      <canvas
        ref={canvasRef}
        className="adm-brain-stage"
        role="img"
        aria-label={`Knowledge graph: ${nodes.length} entries and ${edges.length} links. Use the place picker and the lists to move through it.`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => {
          dragRef.current = null
          ptrRef.current.active = false
          setDragging(false)
          setHoverId(null)
        }}
      />

      {/* Live 3D WebGL2 Helios Orb gliding onto the active focus node (matching Helios Voice & Agents) */}
      <div ref={orbWrapRef} className="adm-brain-helios" aria-hidden="true">
        <Orb state={!streaming ? 'idle' : selectedId ? 'speak' : 'think'} size={44} theme="dark" />
      </div>

      <div className="adm-brain-hud-left">
        <div className="adm-brain-live" data-active={streaming || undefined}>
          <Orb state={streaming ? 'think' : 'idle'} size={18} theme="dark" />
          <Mono size="sm">{streaming ? 'Live synapses' : 'Synapses paused'}</Mono>
        </div>
        <Button size="sm" variant="ghost" onClick={fireWave}>
          Fire wave
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setStreaming((on) => !on)}>
          {streaming ? 'Pause' : 'Resume'}
        </Button>
      </div>

      <div className="adm-brain-zoom">
        <Button size="sm" variant="ghost" onClick={() => setIs3D((v) => !v)} label={is3D ? 'Switch to flat 2D view' : 'Switch to 3D macro view'}>
          {is3D ? '3D' : '2D'}
        </Button>
        <Button size="sm" label="Zoom in" onClick={() => zoomBy(1.3)}>
          +
        </Button>
        <Button size="sm" label="Zoom out" onClick={() => zoomBy(1 / 1.3)}>
          −
        </Button>
        <Button size="sm" onClick={resetFit}>
          Fit
        </Button>
      </div>

      {hoveredNode && hoveredGroup && (
        <div className="adm-brain-tooltip" aria-hidden="true">
          <div className="adm-row-8">
            <span className="adm-brain-key" data-group={hoveredGroup} data-shape={SHAPE[hoveredGroup]} />
            <Mono size="sm" className="muted">
              {CLASSES[hoveredNode.class].label} · {hoveredLinks} {hoveredLinks === 1 ? 'link' : 'links'}
            </Mono>
            {flagged.has(hoveredNode.id) && (
              <Mono size="sm" className="adm-danger">
                · Check
              </Mono>
            )}
          </div>
          <Text size="sm" style={{ fontWeight: 500 }}>
            {hoveredNode.label}
          </Text>
        </div>
      )}

      {!hoveredNode && ticker && streaming && (
        <div className="adm-brain-ticker" data-kind={ticker.kind} aria-hidden="true">
          <Mono size="sm">
            {ticker.from} · {ticker.rel} → {ticker.to}
          </Mono>
        </div>
      )}
    </div>
  )
}
