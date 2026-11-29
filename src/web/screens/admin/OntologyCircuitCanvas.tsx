// Obsidian Macro 3D Circuit Blueprint for the Playbook Ontology:
// 6 building blocks anchored to perspective-projected terminal pads around a
// central live WebGL2 Helios orb, linked by strict octilinear differential-pair
// laser buses with tilt-shift DOF bokeh, optical bloom and cursor parallax.
import { useEffect, useMemo, useRef } from 'react'
import { Mono, Orb } from '../../ui'
import { buildDormantHighways, offsetPolyline, type BoardPoint } from './logic/agentCircuit'
import { GROUPS, type GroupId, type Shape } from './logic/brain'
import { ONTO_CAM_3D, projectBoard3D, projectPoly3D, samplePoly3D, type ProjectedPoly3D } from './logic/macro3d'
import type { OntologyBlueprint, SchemaArc } from './logic/ontologyDiagram'

const DORMANT_HIGHWAYS = buildDormantHighways()
const SHAPE = Object.fromEntries(GROUPS.map((g) => [g.id, g.shape])) as Record<GroupId, Shape>

const GROUP_RGB: Record<GroupId, { rgb: string; hot: string }> = {
  place: { rgb: '92, 174, 255', hot: '234, 246, 255' },
  knowledge: { rgb: '255, 134, 82', hot: '255, 240, 230' },
  actor: { rgb: '54, 224, 162', hot: '230, 255, 245' },
  topic: { rgb: '255, 198, 64', hot: '255, 248, 224' },
  equipment: { rgb: '245, 126, 174', hot: '255, 236, 244' },
  guidance: { rgb: '154, 236, 108', hot: '242, 255, 232' },
}

const HELIOS_LIME = { rgb: '221, 242, 153', hot: '255, 255, 248' }
const DANGER_PAL = { rgb: '255, 107, 94', hot: '255, 234, 228' }

const CHIP_NUM: Record<GroupId, string> = {
  place: '01',
  knowledge: '02 · CORE',
  actor: '03',
  equipment: '04',
  topic: '05',
  guidance: '06',
}

/** Spacious zero-crossing 3D PCB coordinates for the 6 Ontology modules around the central Helios orb. */
const BOARD_POS: Record<GroupId, BoardPoint> = {
  place: { x: -0.84, y: -0.44 },
  knowledge: { x: 0.0, y: -0.06 },
  actor: { x: 0.84, y: -0.44 },
  equipment: { x: -0.78, y: 0.44 },
  topic: { x: 0.02, y: 0.54 },
  guidance: { x: 0.82, y: 0.44 },
}

type RoutedBus = {
  arc: SchemaArc
  pts: BoardPoint[]
  companion: BoardPoint[]
  labelBoard: BoardPoint
  phase: number
  speed: number
}

/** Routes each pillar-to-pillar ontology relation as a crisp octilinear 0°/45°/90° PCB bus. */
function routeOntologyBuses(arcs: readonly SchemaArc[]): RoutedBus[] {
  return arcs.map((arc, idx) => {
    const a = BOARD_POS[arc.from]
    const b = BOARD_POS[arc.to]
    let pts: BoardPoint[]
    let labelBoard: BoardPoint

    if (arc.selfLoop) {
      const dir = arc.from === 'place' || arc.from === 'knowledge' || arc.from === 'actor' ? -1 : 1
      const side = arc.from === 'place' || arc.from === 'equipment' ? -0.08 : arc.from === 'actor' || arc.from === 'guidance' ? 0.08 : 0
      const w = 0.13
      const h = (arc.from === 'knowledge' ? 0.28 : 0.22) * dir
      pts = [
        { x: a.x + side - w, y: a.y },
        { x: a.x + side - w, y: a.y + h * 0.55 },
        { x: a.x + side - w * 0.45, y: a.y + h },
        { x: a.x + side + w * 0.45, y: a.y + h },
        { x: a.x + side + w, y: a.y + h * 0.55 },
        { x: a.x + side + w, y: a.y },
      ]
      labelBoard = { x: a.x + side, y: a.y + h * 1.18 }
    } else if ((arc.from === 'actor' && arc.to === 'place') || (arc.from === 'place' && arc.to === 'actor')) {
      const topY = -0.72
      const dir = b.x > a.x ? 1 : -1
      const diag = 0.24
      pts = [
        a,
        { x: a.x + dir * diag, y: topY },
        { x: b.x - dir * diag, y: topY },
        b,
      ]
      labelBoard = { x: (a.x + b.x) * 0.5, y: topY }
    } else {
      const dx = b.x - a.x
      const dy = b.y - a.y
      const adx = Math.abs(dx)
      const ady = Math.abs(dy)
      const sx = Math.sign(dx)
      const sy = Math.sign(dy)

      const isKnowledgeEquip = (arc.from === 'knowledge' && arc.to === 'equipment') || (arc.from === 'equipment' && arc.to === 'knowledge')
      const split = arc.inferred ? 0.14 : isKnowledgeEquip ? 0.84 : 0.48

      if (Math.min(adx, ady) < 0.06) {
        const shift = arc.inferred ? -0.06 : 0
        pts = [a, { x: (a.x + b.x) * 0.5 + shift, y: (a.y + b.y) * 0.5 }, b]
        labelBoard = { x: (a.x + b.x) * 0.5 + shift, y: (a.y + b.y) * 0.5 }
      } else if (adx >= ady) {
        const straight = adx - ady
        const p1 = { x: a.x + sx * straight * split, y: a.y }
        const p2 = { x: p1.x + sx * ady, y: b.y }
        pts = [a, p1, p2, b]
        labelBoard = { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 }
      } else {
        const straight = ady - adx
        const p1 = { x: a.x, y: a.y + sy * straight * split }
        const p2 = { x: b.x, y: p1.y + sy * adx }
        pts = [a, p1, p2, b]
        labelBoard = { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 }
      }
    }

    return {
      arc,
      pts,
      companion: offsetPolyline(pts, 0.0085),
      labelBoard,
      phase: (idx * 0.27) % 1,
      speed: arc.inferred ? 0.22 : 0.16 + (idx % 3) * 0.025,
    }
  })
}

function strokeSharp(ctx: CanvasRenderingContext2D, poly: ProjectedPoly3D) {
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
  parX: number,
  parY: number,
  W: number,
  H: number,
  stroke: string,
  lineWidth: number,
  fillHole: boolean,
  doubleRing: boolean,
) {
  const c = projectBoard3D(bx, by, 0, ONTO_CAM_3D, parX, parY, W, H)
  const pr = projectBoard3D(bx + rBoard, by, 0, ONTO_CAM_3D, parX, parY, W, H)
  const pd = projectBoard3D(bx, by + rBoard, 0, ONTO_CAM_3D, parX, parY, W, H)
  const rx = Math.max(2, Math.hypot(pr.x - c.x, pr.y - c.y))
  const ry = Math.max(1.4, Math.hypot(pd.x - c.x, pd.y - c.y))
  const ang = Math.atan2(pr.y - c.y, pr.x - c.x)

  ctx.save()
  ctx.translate(c.x, c.y)
  ctx.rotate(ang)
  if (fillHole) {
    ctx.fillStyle = 'rgba(9, 9, 11, 0.94)'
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
    ctx.lineWidth = Math.max(0.65, lineWidth * 0.65 * c.scale)
    ctx.beginPath()
    ctx.ellipse(0, 0, rx * 1.65, ry * 1.65, 0, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()
}

function drawThinWave(ctx: CanvasRenderingContext2D, poly: ProjectedPoly3D, u0: number, u1: number, pal: { rgb: string; hot: string }, alpha: number, boost: number) {
  const a = Math.max(0, Math.min(1, u0))
  const b = Math.max(0, Math.min(1, u1))
  if (b - a < 0.004) return
  const steps = 18
  const pts: BoardPoint[] = []
  for (let i = 0; i <= steps; i++) pts.push(samplePoly3D(poly, a + ((b - a) * i) / steps))
  const p0 = pts[0]
  const p1 = pts[pts.length - 1]
  const sc = Math.max(0.72, Math.min(1.4, poly.endScale || 1))

  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'miter'
  ctx.miterLimit = 4
  ctx.beginPath()
  ctx.moveTo(pts[0].x, pts[0].y)
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y)

  const gGlow = ctx.createLinearGradient(p0.x, p0.y, p1.x, p1.y)
  gGlow.addColorStop(0, `rgba(${pal.rgb}, 0)`)
  gGlow.addColorStop(0.55, `rgba(${pal.rgb}, ${(0.28 * alpha).toFixed(3)})`)
  gGlow.addColorStop(0.86, `rgba(${pal.rgb}, ${(0.68 * alpha).toFixed(3)})`)
  gGlow.addColorStop(1, `rgba(${pal.rgb}, 0)`)
  ctx.strokeStyle = gGlow
  ctx.lineWidth = (3.8 + boost * 2.4) * sc
  ctx.stroke()

  const gCore = ctx.createLinearGradient(p0.x, p0.y, p1.x, p1.y)
  gCore.addColorStop(0, `rgba(${pal.rgb}, 0)`)
  gCore.addColorStop(0.42, `rgba(${pal.rgb}, ${(0.78 * alpha).toFixed(3)})`)
  gCore.addColorStop(0.85, `rgba(${pal.hot}, ${(0.98 * alpha).toFixed(3)})`)
  gCore.addColorStop(1, `rgba(${pal.rgb}, 0)`)
  ctx.strokeStyle = gCore
  ctx.lineWidth = (1.15 + boost * 0.45) * sc
  ctx.stroke()
  ctx.restore()
}

function drawPinpointStar(ctx: CanvasRenderingContext2D, x: number, y: number, pal: { rgb: string; hot: string }, radius: number, core: number, spike: number, alpha: number) {
  ctx.save()
  const g = ctx.createRadialGradient(x, y, 0, x, y, radius)
  g.addColorStop(0, `rgba(${pal.hot}, ${(0.96 * alpha).toFixed(3)})`)
  g.addColorStop(0.22, `rgba(${pal.rgb}, ${(0.62 * alpha).toFixed(3)})`)
  g.addColorStop(0.54, `rgba(${pal.rgb}, ${(0.14 * alpha).toFixed(3)})`)
  g.addColorStop(1, `rgba(${pal.rgb}, 0)`)
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, Math.PI * 2)
  ctx.fill()

  if (spike > 2) {
    const arm = (dx: number, dy: number) => {
      const lg = ctx.createLinearGradient(x - dx, y - dy, x + dx, y + dy)
      lg.addColorStop(0, `rgba(${pal.rgb}, 0)`)
      lg.addColorStop(0.5, `rgba(${pal.hot}, ${(0.88 * alpha).toFixed(3)})`)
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

export type OntologyCircuitCanvasProps = {
  blueprint: OntologyBlueprint
  activeId: GroupId | null
  selectedId: GroupId | null
  onHover: (id: GroupId | null) => void
  onSelect: (id: GroupId) => void
}

export function OntologyCircuitCanvas({ blueprint, activeId, selectedId, onHover, onSelect }: OntologyCircuitCanvasProps) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const orbWrapRef = useRef<HTMLDivElement>(null)
  const moduleRefs = useRef<Record<string, HTMLDivElement | null>>({})
  const labelRefs = useRef<Record<string, HTMLDivElement | null>>({})

  const buses = useMemo(() => routeOntologyBuses(blueprint.arcs), [blueprint.arcs])
  const activeRef = useRef<GroupId | null>(activeId)
  const selectedRef = useRef<GroupId | null>(selectedId)

  useEffect(() => {
    activeRef.current = activeId
  }, [activeId])
  useEffect(() => {
    selectedRef.current = selectedId
  }, [selectedId])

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

    let W = 820
    let H = 480
    let dpr = Math.min(2, window.devicePixelRatio || 1)
    let bw = 410
    let bh = 240
    let qw = 230
    let qh = 135
    let parX = 0
    let parY = 0
    const ptr = { x: W * 0.5, y: H * 0.48, smoothX: W * 0.5, smoothY: H * 0.48, active: false }

    const resize = () => {
      const rect = wrap.getBoundingClientRect()
      W = Math.max(320, Math.round(rect.width || 820))
      H = Math.max(320, Math.round(rect.height || 480))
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
      mctx.translate(bw * 0.5, bh * 0.46)
      mctx.rotate(-0.1)
      const span = bh * 1.4
      const g = mctx.createLinearGradient(0, -span * 0.56, 0, span * 0.58)
      g.addColorStop(0.0, 'rgba(255,255,255,0.88)')
      g.addColorStop(0.22, 'rgba(255,255,255,0.4)')
      g.addColorStop(0.38, 'rgba(255,255,255,0)')
      g.addColorStop(0.74, 'rgba(255,255,255,0)')
      g.addColorStop(0.92, 'rgba(255,255,255,0.24)')
      g.addColorStop(1.0, 'rgba(255,255,255,0.44)')
      mctx.fillStyle = g
      mctx.fillRect(-bw, -span, bw * 2, span * 2)
      mctx.restore()
    }

    const onMove = (e: PointerEvent) => {
      const rect = wrap.getBoundingClientRect()
      ptr.x = e.clientX - rect.left
      ptr.y = e.clientY - rect.top
      ptr.active = true
    }
    const onLeave = () => {
      ptr.active = false
    }

    wrap.addEventListener('pointermove', onMove)
    wrap.addEventListener('pointerleave', onLeave)
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null
    ro?.observe(wrap)
    resize()

    let rafId = 0
    let lastTs = performance.now()
    let animT = 0

    const frame = (ts: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000))
      lastTs = ts
      if (!reducedMotion) animT += dt

      const lf = reducedMotion ? 0.35 : 1 - Math.exp(-8.5 * dt)
      ptr.smoothX += (ptr.x - ptr.smoothX) * lf
      ptr.smoothY += (ptr.y - ptr.smoothY) * lf
      const tpx = reducedMotion || !ptr.active ? 0 : (ptr.smoothX / Math.max(1, W) - 0.5) * 2
      const tpy = reducedMotion || !ptr.active ? 0 : (ptr.smoothY / Math.max(1, H) - 0.5) * 2
      const pr = 1 - Math.exp(-4.5 * dt)
      parX += (tpx - parX) * pr
      parY += (tpy - parY) * pr

      const curActive = activeRef.current
      const curSelected = selectedRef.current

      // Sync central Helios Orb (unobstructed!) & floating obsidian glass cards smoothly in 3D parallax.
      const coreScreen = projectBoard3D(BOARD_POS.knowledge.x, BOARD_POS.knowledge.y, 0.04, ONTO_CAM_3D, parX, parY, W, H)
      if (orbWrapRef.current) {
        orbWrapRef.current.style.transform = `translate(${coreScreen.x.toFixed(1)}px, ${(coreScreen.y - 34).toFixed(1)}px) translate(-50%, -50%)`
      }

      for (const pillar of blueprint.pillars) {
        const el = moduleRefs.current[pillar.id]
        if (!el) continue
        const bp = BOARD_POS[pillar.id]
        const p = projectBoard3D(bp.x, bp.y, pillar.id === 'knowledge' ? 0.02 : 0.02, ONTO_CAM_3D, parX, parY, W, H)
        const yOffset = pillar.id === 'knowledge' ? 42 : 0
        el.style.transform = `translate(${p.x.toFixed(1)}px, ${(p.y + yOffset).toFixed(1)}px) translate(-50%, -50%)`
      }

      for (const bus of buses) {
        const el = labelRefs.current[bus.arc.key]
        if (!el) continue
        const lp = projectBoard3D(bus.labelBoard.x, bus.labelBoard.y, 0.015, ONTO_CAM_3D, parX, parY, W, H)
        el.style.transform = `translate(${lp.x.toFixed(1)}px, ${lp.y.toFixed(1)}px) translate(-50%, -50%)`
      }

      // ---- PASS 1: SHARP 3D MACRO PCB BLUEPRINT ON sharpC --------------------
      sctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      sctx.clearRect(0, 0, W, H)

      // 1. Cursor-following Arbio #DDF299 obsidian lantern.
      const mx = ptr.smoothX
      const my = ptr.smoothY
      const ptrA = ptr.active ? 1 : 0.25
      const lantern = sctx.createRadialGradient(mx, my, 0, mx, my, 290)
      lantern.addColorStop(0, `rgba(221, 242, 153, ${(0.11 * ptrA).toFixed(3)})`)
      lantern.addColorStop(0.45, `rgba(221, 242, 153, ${(0.032 * ptrA).toFixed(3)})`)
      lantern.addColorStop(1, 'rgba(221, 242, 153, 0)')
      sctx.fillStyle = lantern
      sctx.fillRect(0, 0, W, H)

      // Soft Helios light pool directly beneath central Knowledge orb.
      const corePad = projectBoard3D(BOARD_POS.knowledge.x, BOARD_POS.knowledge.y, 0, ONTO_CAM_3D, parX, parY, W, H)
      const orbPool = sctx.createRadialGradient(corePad.x, corePad.y, 8, corePad.x, corePad.y, 210)
      orbPool.addColorStop(0, 'rgba(221, 242, 153, 0.20)')
      orbPool.addColorStop(0.45, 'rgba(221, 242, 153, 0.045)')
      orbPool.addColorStop(1, 'rgba(221, 242, 153, 0)')
      sctx.fillStyle = orbPool
      sctx.fillRect(0, 0, W, H)

      // 2. Dormant monochrome octilinear substrate highways (matching Agents & Brain).
      sctx.lineCap = 'round'
      sctx.lineJoin = 'miter'
      sctx.miterLimit = 4
      for (const bg of DORMANT_HIGHWAYS) {
        const poly = projectPoly3D(bg.pts, ONTO_CAM_3D, parX, parY, W, H)
        sctx.strokeStyle = `rgba(255, 255, 255, ${(bg.alpha * 0.9).toFixed(3)})`
        sctx.lineWidth = 0.72 * Math.max(0.65, Math.min(1.25, poly.endScale))
        strokeSharp(sctx, poly)
      }

      // 3. Active parallel octilinear differential-pair Ontology buses + thin Helios laser waves.
      for (const bus of buses) {
        const poly = projectPoly3D(bus.pts, ONTO_CAM_3D, parX, parY, W, H)
        const compPoly = projectPoly3D(bus.companion, ONTO_CAM_3D, parX, parY, W, H)
        const touchesActive = curActive !== null && (bus.arc.from === curActive || bus.arc.to === curActive)
        const dimmed = curActive !== null && !touchesActive
        const fE = dimmed ? 0.14 : 1
        const hE = touchesActive ? 1 : 0
        const pal = bus.arc.inferred ? DANGER_PAL : touchesActive ? HELIOS_LIME : GROUP_RGB[bus.arc.from]
        const sc = Math.max(0.72, Math.min(1.4, poly.endScale))

        // Companion differential-pair hairline.
        sctx.strokeStyle = `rgba(${pal.rgb}, ${((bus.arc.inferred ? 0.28 : 0.18) + hE * 0.34) * fE})`
        sctx.lineWidth = (0.72 + hE * 0.25) * sc
        strokeSharp(sctx, compPoly)

        // Hero hairline glow + core.
        sctx.strokeStyle = `rgba(${pal.rgb}, ${((0.24 + hE * 0.32) * fE).toFixed(3)})`
        sctx.lineWidth = (3.4 + hE * 2.4) * sc
        strokeSharp(sctx, poly)

        if (bus.arc.inferred) {
          sctx.save()
          sctx.setLineDash([5, 4])
          if (!reducedMotion) sctx.lineDashOffset = -animT * 20
          sctx.strokeStyle = `rgba(${pal.rgb}, ${((0.72 + hE * 0.25) * fE).toFixed(3)})`
          sctx.lineWidth = (1.15 + hE * 0.5) * sc
          strokeSharp(sctx, poly)
          sctx.restore()
        } else {
          sctx.strokeStyle = `rgba(${pal.rgb}, ${((0.52 + hE * 0.44) * fE).toFixed(3)})`
          sctx.lineWidth = (1.1 + hE * 0.5) * sc
          strokeSharp(sctx, poly)
        }

        // Flowing Helios thin laser light waves.
        if (!reducedMotion && !dimmed) {
          const waveCount = touchesActive ? 2 : 1
          for (let w = 0; w < waveCount; w++) {
            const head = (animT * bus.speed + bus.phase + w * 0.5) % 1.24
            drawThinWave(sctx, poly, head - (0.28 + hE * 0.08), head, pal, (0.92 + hE * 0.08) * fE, hE)
          }
        }
      }

      // 4. Perspective-projected machined terminal pads + pinpoint stars under all 6 modules.
      for (const pillar of blueprint.pillars) {
        const bp = BOARD_POS[pillar.id]
        const isSel = curSelected === pillar.id
        const isAct = curActive === pillar.id
        const connected =
          curActive === null ||
          curActive === pillar.id ||
          blueprint.arcs.some((a) => (a.from === curActive && a.to === pillar.id) || (a.to === curActive && a.from === pillar.id))
        const fE = connected ? 1 : 0.2
        const pal = isSel ? HELIOS_LIME : GROUP_RGB[pillar.id]
        const p = projectBoard3D(bp.x, bp.y, 0, ONTO_CAM_3D, parX, parY, W, H)
        const sc = Math.max(0.75, Math.min(1.4, p.scale))

        drawTerminalRing(sctx, bp.x, bp.y, pillar.id === 'knowledge' ? 0.055 : 0.036, parX, parY, W, H, `rgba(${pal.rgb}, ${((0.72 + (isAct ? 0.26 : 0)) * fE).toFixed(3)})`, 1.25, true, true)

        if ((isSel || isAct || pillar.id === 'knowledge') && !reducedMotion) {
          const br = 0.5 + 0.5 * Math.sin(animT * 2.1 + bp.x * 4)
          drawTerminalRing(sctx, bp.x, bp.y, (pillar.id === 'knowledge' ? 0.085 : 0.056) + br * 0.035, parX, parY, W, H, `rgba(${HELIOS_LIME.rgb}, ${((0.46 - br * 0.26) * fE).toFixed(3)})`, 1.0, false, false)
        }

        drawPinpointStar(
          sctx,
          p.x,
          p.y,
          pal,
          (isSel || isAct ? 28 : 18) * sc,
          (isSel || isAct ? 2.6 : 1.9) * sc,
          (isSel || isAct ? 14 : 8) * sc,
          (0.88 + (isAct ? 0.12 : 0)) * fE,
        )
        if (isSel || isAct) {
          drawAnamorphic(sctx, p.x, p.y, 82 * sc, pal.rgb, 0.32)
        }
      }

      // ---- PASS 2 & 3: OPTICAL TILT-SHIFT DOF + BLOOM COMPOSITE --------------
      bctx.clearRect(0, 0, bw, bh)
      bctx.filter = 'blur(4px)'
      bctx.drawImage(sharpC, 0, 0, bw, bh)
      bctx.filter = 'none'

      mbctx.clearRect(0, 0, bw, bh)
      mbctx.globalCompositeOperation = 'source-over'
      mbctx.drawImage(blurC, 0, 0)
      mbctx.globalCompositeOperation = 'destination-in'
      mbctx.drawImage(maskC, 0, 0)
      mbctx.globalCompositeOperation = 'source-over'

      blctx.clearRect(0, 0, qw, qh)
      blctx.filter = 'blur(8px)'
      blctx.drawImage(sharpC, 0, 0, qw, qh)
      blctx.filter = 'none'

      mainCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
      mainCtx.clearRect(0, 0, W, H)
      mainCtx.drawImage(sharpC, 0, 0, W, H)
      mainCtx.drawImage(mBlurC, 0, 0, W, H)
      mainCtx.save()
      mainCtx.globalCompositeOperation = 'lighter'
      mainCtx.globalAlpha = 0.4
      mainCtx.drawImage(bloomC, 0, 0, W, H)
      mainCtx.restore()

      rafId = requestAnimationFrame(frame)
    }

    rafId = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(rafId)
      ro?.disconnect()
      wrap.removeEventListener('pointermove', onMove)
      wrap.removeEventListener('pointerleave', onLeave)
    }
  }, [blueprint.pillars, blueprint.arcs, buses])

  return (
    <div ref={wrapRef} className="adm-onto-3d-stage">
      <canvas
        ref={canvasRef}
        className="adm-onto-3d-canvas"
        role="img"
        aria-label={`Ontology blueprint: ${blueprint.pillars.length} building blocks and ${blueprint.relationCount} verified link rules.`}
      />

      {/* Central live WebGL2 Helios Orb floating unobstructed above the Knowledge Core pedestal */}
      <div ref={orbWrapRef} className="adm-onto-3d-orb" aria-hidden="true">
        <Orb state="think" size={68} theme="dark" />
      </div>

      {/* Inline floating glass verb badges on active 3D buses */}
      {buses.map((bus) => {
        const touchesActive = activeId !== null && (bus.arc.from === activeId || bus.arc.to === activeId)
        const visible = touchesActive || (activeId === null && bus.arc.inferred && bus.arc.selfLoop)
        return (
          <div
            key={`bus-lbl-${bus.arc.key}`}
            ref={(el) => {
              labelRefs.current[bus.arc.key] = el
            }}
            className="adm-onto-3d-buslbl"
            data-visible={visible || undefined}
            data-inferred={bus.arc.inferred || undefined}
            aria-hidden="true"
          >
            <Mono size="sm">{bus.arc.summary}</Mono>
          </div>
        )
      })}

      {/* 6 crisp floating obsidian glass modules positioned in 3D parallax over their PCB pads */}
      {blueprint.pillars.map((pillar) => {
        const isSel = selectedId === pillar.id
        const isAct = activeId === pillar.id
        const connected =
          activeId === null ||
          activeId === pillar.id ||
          blueprint.arcs.some((a) => (a.from === activeId && a.to === pillar.id) || (a.to === activeId && a.from === pillar.id))
        const subKinds = pillar.classes.filter((c) => c.depth === 1).length

        return (
          <div
            key={pillar.id}
            ref={(el) => {
              moduleRefs.current[pillar.id] = el
            }}
            className="adm-onto-3d-mod"
            data-group={pillar.id}
            data-core={pillar.id === 'knowledge' || undefined}
            data-selected={isSel || undefined}
            data-active={isAct || undefined}
            data-dim={!connected || undefined}
            onPointerEnter={() => onHover(pillar.id)}
            onPointerLeave={() => onHover(null)}
            onClick={() => onSelect(pillar.id)}
          >
            <div className="adm-onto-3d-mod-top">
              <Mono size="sm" className="adm-onto-3d-code">
                {CHIP_NUM[pillar.id]}
              </Mono>
              <Mono size="sm" className="adm-onto-3d-num">
                {pillar.total}
              </Mono>
            </div>
            <div className="adm-onto-3d-mod-mid">
              <span className="adm-brain-key" data-group={pillar.id} data-shape={SHAPE[pillar.id]} aria-hidden="true" />
              <span className="adm-onto-3d-title">{pillar.label}</span>
            </div>
            <Mono size="sm" className="adm-onto-3d-sub">
              {subKinds > 0 ? `${subKinds} kinds` : pillar.id === 'topic' ? `${blueprint.topicCount} subjects` : 'Unit gear'}
            </Mono>
          </div>
        )
      })}
    </div>
  )
}
