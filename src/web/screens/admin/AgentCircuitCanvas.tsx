// Full-viewport 60fps Obsidian Macro 3D PCB Canvas for the Agents screen:
// strict octilinear (0°/45°/90°) parallel copper buses, razor-thin 1px laser
// hairlines, crisp pinpoint star terminals, optical tilt-shift DOF bokeh, and
// smooth cursor-following #DDF299 illumination (with zero background dots).
import { useEffect, useRef } from 'react'
import { useTheme } from '../../ui'
import {
  buildDormantHighways,
  matchesCircuitFilter,
  ORB_BOARD,
  routeCircuitBranches,
  type BoardPoint,
  type CircuitBranch,
  type CircuitFilter,
  type CircuitStatus,
  type RoutedBranch,
} from './logic/agentCircuit'

export type HoverSnapshot = {
  branchId: string | null
  clientX: number
  clientY: number
}

export type AgentCircuitCanvasProps = {
  branches: readonly CircuitBranch[]
  filter: CircuitFilter
  selectedId: string | null
  highlightedIds: ReadonlySet<string>
  flowPaused: boolean
  pulseSignal: number
  onOrbScreenChange(pos: { x: number; y: number }): void
  onHoverChange(hover: HoverSnapshot): void
  onSelectBranch(branchId: string | null): void
}

type ProjectedPoly = {
  pts: BoardPoint[]
  scales: number[]
  cum: number[]
  totalLength: number
  end: BoardPoint
  endScale: number
}

const CAM = {
  pitch: 0.92,
  yaw: -0.32,
  roll: 0.03,
  camDist: 2.12,
  fov: 1.48,
  centerX: 0.51,
  centerY: 0.49,
}

const DORMANT_HIGHWAYS = buildDormantHighways()

/**
 * The board's inks. Dark: Arbio lime light on obsidian. Light: the same lime
 * deepened to olive, so traces and glows still read on a pale board.
 */
type Inks = { brand: string; substrate: string; hole: string; bloom: GlobalCompositeOperation; bloomAlpha: number }
const DARK_INKS: Inks = { brand: '221, 242, 153', substrate: '255, 255, 255', hole: 'rgba(9, 9, 11, 0.92)', bloom: 'lighter', bloomAlpha: 0.38 }
const LIGHT_INKS: Inks = { brand: '96, 128, 16', substrate: '18, 18, 22', hole: 'rgba(250, 250, 246, 0.94)', bloom: 'multiply', bloomAlpha: 0.22 }
/** The inks of the frame being drawn (one board on screen at a time). */
let inks: Inks = DARK_INKS

function paletteFor(status: CircuitStatus) {
  const light = inks === LIGHT_INKS
  if (status === 'takeover') return light ? { rgb: '205, 52, 40', hot: '130, 22, 12' } : { rgb: '255, 107, 94', hot: '255, 234, 228' }
  if (status === 'paused') return light ? { rgb: '120, 120, 126', hot: '60, 60, 66' } : { rgb: '147, 147, 147', hot: '212, 212, 216' }
  return light ? { rgb: '96, 128, 16', hot: '44, 62, 4' } : { rgb: '221, 242, 153', hot: '255, 255, 248' }
}

function projectPoint(bx: number, by: number, parX: number, parY: number, W: number, H: number) {
  const yaw = CAM.yaw + parX * 0.03
  const pitch = CAM.pitch + parY * 0.022
  const cy = Math.cos(yaw)
  const sy = Math.sin(yaw)
  const rx = bx * cy - by * sy
  const ry = bx * sy + by * cy
  const cp = Math.cos(pitch)
  const sp = Math.sin(pitch)
  const ty = ry * cp
  const tz = ry * sp
  const cr = Math.cos(CAM.roll)
  const sr = Math.sin(CAM.roll)
  const fx = rx * cr - ty * sr
  const fy = rx * sr + ty * cr
  const zCam = Math.max(0.45, CAM.camDist - tz)
  const unit = Math.min(W, H) * CAM.fov
  const sc = unit / zCam
  return {
    x: W * CAM.centerX + fx * sc,
    y: H * CAM.centerY + fy * sc,
    scale: sc / (unit / CAM.camDist),
  }
}

function projectPoly(boardPts: readonly BoardPoint[], parX: number, parY: number, W: number, H: number): ProjectedPoly {
  const pts: BoardPoint[] = []
  const scales: number[] = []
  const cum: number[] = [0]
  let total = 0
  for (let i = 0; i < boardPts.length; i++) {
    const pr = projectPoint(boardPts[i].x, boardPts[i].y, parX, parY, W, H)
    pts.push({ x: pr.x, y: pr.y })
    scales.push(pr.scale)
    if (i > 0) {
      total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
      cum.push(total)
    }
  }
  return { pts, scales, cum, totalLength: Math.max(1, total), end: pts[pts.length - 1], endScale: scales[scales.length - 1] }
}

function samplePoly(poly: ProjectedPoly, u: number): BoardPoint {
  const target = Math.max(0, Math.min(1, u)) * poly.totalLength
  const { cum, pts } = poly
  let lo = 0
  let hi = cum.length - 1
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1
    if (cum[mid] <= target) lo = mid
    else hi = mid
  }
  const t = (target - cum[lo]) / Math.max(1e-5, cum[hi] - cum[lo])
  return { x: pts[lo].x + (pts[hi].x - pts[lo].x) * t, y: pts[lo].y + (pts[hi].y - pts[lo].y) * t }
}

function closestOnPoly(poly: ProjectedPoly, px: number, py: number) {
  let bestD = Infinity
  let bx = poly.pts[0].x
  let by = poly.pts[0].y
  let bLen = 0
  const { pts, cum } = poly
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i].x
    const ay = pts[i].y
    const dx = pts[i + 1].x - ax
    const dy = pts[i + 1].y - ay
    const lSq = dx * dx + dy * dy
    const t = lSq > 1e-6 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lSq)) : 0
    const cx = ax + dx * t
    const cy = ay + dy * t
    const d = (px - cx) * (px - cx) + (py - cy) * (py - cy)
    if (d < bestD) {
      bestD = d
      bx = cx
      by = cy
      bLen = cum[i] + Math.sqrt(lSq) * t
    }
  }
  return { dist: Math.sqrt(bestD), x: bx, y: by, u: bLen / poly.totalLength }
}

function strokeSharp(ctx: CanvasRenderingContext2D, poly: ProjectedPoly) {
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
  const c = projectPoint(bx, by, parX, parY, W, H)
  const pr = projectPoint(bx + rBoard, by, parX, parY, W, H)
  const pd = projectPoint(bx, by + rBoard, parX, parY, W, H)
  const rx = Math.max(1.5, Math.hypot(pr.x - c.x, pr.y - c.y))
  const ry = Math.max(1.1, Math.hypot(pd.x - c.x, pd.y - c.y))
  const ang = Math.atan2(pr.y - c.y, pr.x - c.x)

  ctx.save()
  ctx.translate(c.x, c.y)
  ctx.rotate(ang)
  if (fillHole) {
    ctx.fillStyle = inks.hole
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
    ctx.lineWidth = Math.max(0.6, lineWidth * 0.65 * c.scale)
    ctx.beginPath()
    ctx.ellipse(0, 0, rx * 1.65, ry * 1.65, 0, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()
}

function drawThinWave(
  ctx: CanvasRenderingContext2D,
  poly: ProjectedPoly,
  u0: number,
  u1: number,
  pal: { rgb: string; hot: string },
  alpha: number,
  hoverBoost: number,
) {
  const a = Math.max(0, Math.min(1, u0))
  const b = Math.max(0, Math.min(1, u1))
  if (b - a < 0.003) return
  const steps = 20
  const pts: BoardPoint[] = []
  for (let i = 0; i <= steps; i++) pts.push(samplePoly(poly, a + ((b - a) * i) / steps))
  const p0 = pts[0]
  const p1 = pts[pts.length - 1]
  const midIdx = Math.min(poly.scales.length - 1, Math.max(0, Math.round(((a + b) * 0.5) * (poly.scales.length - 1))))
  const sc = Math.max(0.7, Math.min(1.4, poly.scales[midIdx] || 1))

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
  gGlow.addColorStop(0.86, `rgba(${pal.rgb}, ${(0.64 * alpha).toFixed(3)})`)
  gGlow.addColorStop(1, `rgba(${pal.rgb}, 0)`)
  ctx.strokeStyle = gGlow
  ctx.lineWidth = (3.6 + hoverBoost * 2.4) * sc
  ctx.stroke()

  const gCore = ctx.createLinearGradient(p0.x, p0.y, p1.x, p1.y)
  gCore.addColorStop(0, `rgba(${pal.rgb}, 0)`)
  gCore.addColorStop(0.42, `rgba(${pal.rgb}, ${(0.76 * alpha).toFixed(3)})`)
  gCore.addColorStop(0.85, `rgba(${pal.hot}, ${(0.98 * alpha).toFixed(3)})`)
  gCore.addColorStop(1, `rgba(${pal.rgb}, 0)`)
  ctx.strokeStyle = gCore
  ctx.lineWidth = (1.15 + hoverBoost * 0.45) * sc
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
  ctx.fillRect(x - width, y - 2.2, width * 2, 4.4)
}

export function AgentCircuitCanvas(props: AgentCircuitCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // Light or dark board, read by every frame.
  const light = useTheme().theme === 'light'
  const lightRef = useRef(light)
  useEffect(() => {
    lightRef.current = light
  }, [light])
  const latestRef = useRef(props)
  const routesRef = useRef<RoutedBranch[]>([])
  const pulseRef = useRef(0)

  useEffect(() => {
    latestRef.current = props
    routesRef.current = routeCircuitBranches(props.branches)
  }, [props])

  useEffect(() => {
    if (props.pulseSignal > 0) pulseRef.current = 1
  }, [props.pulseSignal])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return

    let mainCtx: CanvasRenderingContext2D | null = null
    try {
      mainCtx = canvas.getContext('2d')
    } catch {
      mainCtx = null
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
    let parX = 0
    let parY = 0
    let orbX = W * 0.52
    let orbY = H * 0.40
    let lastOrbX = -1
    let lastOrbY = -1
    let hoveredId: string | null = null
    let projected: { route: RoutedBranch; poly: ProjectedPoly }[] = []

    const ptr = { x: W * 0.52, y: H * 0.40, smoothX: W * 0.52, smoothY: H * 0.40, active: false }
    const hoverEnergy: Record<string, number> = {}
    const focusEnergy: Record<string, number> = {}

    function resize() {
      if (!canvas || !mctx) return
      const rect = canvas.getBoundingClientRect()
      W = Math.max(320, Math.round(rect.width || window.innerWidth))
      H = Math.max(320, Math.round(rect.height || window.innerHeight))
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
      mctx.rotate(-0.15)
      const span = bh * 1.4
      const g = mctx.createLinearGradient(0, -span * 0.58, 0, span * 0.62)
      g.addColorStop(0.0, 'rgba(255,255,255,0.92)')
      g.addColorStop(0.24, 'rgba(255,255,255,0.52)')
      g.addColorStop(0.41, 'rgba(255,255,255,0)')
      g.addColorStop(0.70, 'rgba(255,255,255,0)')
      g.addColorStop(0.88, 'rgba(255,255,255,0.28)')
      g.addColorStop(1.0, 'rgba(255,255,255,0.50)')
      mctx.fillStyle = g
      mctx.fillRect(-bw, -span, bw * 2, span * 2)
      mctx.restore()
    }

    function hitTest(px: number, py: number): string | null {
      if (Math.hypot(px - orbX, py - orbY) < 48) return null
      let best: string | null = null
      let bestD = 23
      for (const item of projected) {
        const tip = Math.hypot(px - item.poly.end.x, py - item.poly.end.y)
        const hit = closestOnPoly(item.poly, px, py)
        if (hit.u < 0.08) continue
        const d = Math.min(hit.dist, tip * 0.72)
        if (d < bestD) {
          bestD = d
          best = item.route.id
        }
      }
      return best
    }

    const onPointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect()
      const x = e.clientX - rect.left
      const y = e.clientY - rect.top
      ptr.x = x
      ptr.y = y
      ptr.active = true
      const hit = hitTest(x, y)
      hoveredId = hit
      canvas.style.cursor = hit ? 'pointer' : 'default'
      latestRef.current.onHoverChange({ branchId: hit, clientX: e.clientX, clientY: e.clientY })
    }

    const onPointerLeave = () => {
      ptr.active = false
      hoveredId = null
      canvas.style.cursor = 'default'
      latestRef.current.onHoverChange({ branchId: null, clientX: 0, clientY: 0 })
    }

    const onClick = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect()
      const hit = hitTest(e.clientX - rect.left, e.clientY - rect.top)
      latestRef.current.onSelectBranch(hit)
    }

    canvas.addEventListener('pointermove', onPointerMove)
    canvas.addEventListener('pointerleave', onPointerLeave)
    canvas.addEventListener('click', onClick)

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null
    ro?.observe(canvas)
    window.addEventListener('resize', resize)
    resize()

    let rafId = 0
    let lastTs = performance.now()
    let animT = 0

    function frame(ts: number) {
      if (!mainCtx || !sctx || !bctx || !mbctx || !blctx) return
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000))
      lastTs = ts

      const p = latestRef.current
      const lf = reducedMotion ? 0.35 : 1 - Math.exp(-8.5 * dt)
      ptr.smoothX += (ptr.x - ptr.smoothX) * lf
      ptr.smoothY += (ptr.y - ptr.smoothY) * lf
      if (!p.flowPaused && !reducedMotion) animT += dt

      const tpx = reducedMotion ? 0 : (ptr.smoothX / Math.max(1, W) - 0.5) * 2
      const tpy = reducedMotion ? 0 : (ptr.smoothY / Math.max(1, H) - 0.5) * 2
      const pr = 1 - Math.exp(-4.5 * dt)
      parX += (tpx - parX) * pr
      parY += (tpy - parY) * pr

      const orbPos = projectPoint(ORB_BOARD.x, ORB_BOARD.y, parX, parY, W, H)
      orbX = orbPos.x
      orbY = orbPos.y
      if (Math.hypot(orbX - lastOrbX, orbY - lastOrbY) > 0.35) {
        lastOrbX = orbX
        lastOrbY = orbY
        p.onOrbScreenChange({ x: orbX, y: orbY })
      }

      pulseRef.current = Math.max(0, pulseRef.current - dt * 1.3)
      const mx = ptr.smoothX
      const my = ptr.smoothY
      const ptrA = ptr.active ? 1 : 0.22

      inks = lightRef.current ? LIGHT_INKS : DARK_INKS
      sctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      sctx.clearRect(0, 0, W, H)

      // 1. Cursor-following Arbio light-green lantern
      const lantern = sctx.createRadialGradient(mx, my, 0, mx, my, 290)
      lantern.addColorStop(0, `rgba(${inks.brand}, ${(0.105 * ptrA).toFixed(3)})`)
      lantern.addColorStop(0.45, `rgba(${inks.brand}, ${(0.032 * ptrA).toFixed(3)})`)
      lantern.addColorStop(1, `rgba(${inks.brand}, 0)`)
      sctx.fillStyle = lantern
      sctx.fillRect(0, 0, W, H)

      // Soft board light pool directly beneath Helios
      const orbPool = sctx.createRadialGradient(orbX, orbY + 10, 8, orbX, orbY + 10, 185)
      orbPool.addColorStop(0, `rgba(${inks.brand}, ${(0.16 + pulseRef.current * 0.14).toFixed(3)})`)
      orbPool.addColorStop(0.45, `rgba(${inks.brand}, 0.036)`)
      orbPool.addColorStop(1, `rgba(${inks.brand}, 0)`)
      sctx.fillStyle = orbPool
      sctx.fillRect(0, 0, W, H)

      // 2. Dormant monochrome octilinear substrate lines ONLY (zero background dots!)
      sctx.lineCap = 'round'
      sctx.lineJoin = 'miter'
      sctx.miterLimit = 4

      for (const bg of DORMANT_HIGHWAYS) {
        const poly = projectPoly(bg.pts, parX, parY, W, H)
        sctx.strokeStyle = `rgba(${inks.substrate}, ${bg.alpha.toFixed(3)})`
        sctx.lineWidth = 0.75 * Math.max(0.65, Math.min(1.25, poly.endScale))
        strokeSharp(sctx, poly)

        if (ptr.active) {
          const near = closestOnPoly(poly, mx, my)
          if (near.dist < 185) {
            const w = Math.pow(1 - near.dist / 185, 2) * 0.38
            const rg = sctx.createRadialGradient(mx, my, 0, mx, my, 185)
            rg.addColorStop(0, `rgba(${inks.brand}, ${w.toFixed(3)})`)
            rg.addColorStop(1, `rgba(${inks.brand}, 0)`)
            sctx.strokeStyle = rg
            sctx.lineWidth = 0.95 * Math.max(0.7, Math.min(1.25, poly.endScale))
            strokeSharp(sctx, poly)
          }
        }
      }

      // 3. Active parallel octilinear agent branches
      const byId = new Map(p.branches.map((b) => [b.id, b]))
      const lerpRate = reducedMotion ? 1 : 1 - Math.exp(-9.5 * dt)
      projected = []

      for (const route of routesRef.current) {
        const branch = byId.get(route.id)
        if (!branch) continue

        if (hoverEnergy[branch.id] == null) hoverEnergy[branch.id] = 0
        if (focusEnergy[branch.id] == null) focusEnergy[branch.id] = 1

        const poly = projectPoly(route.pts, parX, parY, W, H)
        const compPoly = projectPoly(route.companion, parX, parY, W, H)
        projected.push({ route, poly })

        const isHov = hoveredId === branch.id
        const isSel = p.selectedId === branch.id
        const isHl = p.highlightedIds.has(branch.id)
        const dimmed =
          p.highlightedIds.size > 0
            ? !p.highlightedIds.has(branch.id)
            : !matchesCircuitFilter(branch, p.filter)

        hoverEnergy[branch.id] += ((isHov || isSel || isHl ? 1 : 0) - hoverEnergy[branch.id]) * lerpRate
        focusEnergy[branch.id] += ((dimmed ? 0.14 : 1) - focusEnergy[branch.id]) * lerpRate

        const hE = hoverEnergy[branch.id]
        const fE = focusEnergy[branch.id]
        const pal = paletteFor(branch.status)
        const near = closestOnPoly(poly, mx, my)
        const prox = ptr.active ? Math.max(0, 1 - near.dist / 160) : 0
        const scEnd = Math.max(0.7, Math.min(1.45, poly.endScale))

        // Crisp tight differential-pair companion hairline
        const compA = ((branch.status === 'takeover' ? 0.28 : 0.16) + hE * 0.36 + prox * 0.12) * fE
        sctx.strokeStyle = `rgba(${pal.rgb}, ${Math.min(0.8, compA).toFixed(3)})`
        sctx.lineWidth = (0.72 + hE * 0.28) * Math.max(0.7, Math.min(1.3, compPoly.endScale))
        strokeSharp(sctx, compPoly)

        // Hero hairline trace glow + 1.05px core
        const baseA =
          branch.status === 'takeover'
            ? 0.68
            : branch.status === 'approval'
              ? 0.56
              : branch.status === 'working'
                ? 0.44
                : branch.status === 'solved'
                  ? 0.48
                  : 0.26
        const traceA = Math.min(1, (baseA + hE * 0.46 + prox * 0.16) * fE)

        sctx.strokeStyle = `rgba(${pal.rgb}, ${(traceA * (0.22 + hE * 0.32)).toFixed(3)})`
        sctx.lineWidth = (3.2 + hE * 2.5) * scEnd
        strokeSharp(sctx, poly)

        sctx.strokeStyle = `rgba(${pal.rgb}, ${traceA.toFixed(3)})`
        sctx.lineWidth = (1.05 + hE * 0.55) * scEnd
        strokeSharp(sctx, poly)

        // State-specific flowing laser light waves
        if (!reducedMotion && branch.status !== 'paused') {
          if (branch.status === 'working') {
            for (let w = 0; w < 2; w++) {
              const head = (animT * route.speed + route.phase + w * 0.5) % 1.22
              drawThinWave(sctx, poly, head - (0.27 + hE * 0.08), head, pal, (0.9 + hE * 0.1) * fE, hE)
            }
          } else if (branch.status === 'approval') {
            const raw = (animT * 0.13 + route.phase) % 1.18
            const head = Math.min(1, 1 - Math.pow(1 - Math.min(1, raw), 1.65))
            drawThinWave(sctx, poly, head - 0.25, head, pal, 0.94 * fE, hE)
          } else if (branch.status === 'takeover') {
            const cyc = (animT * 0.16 + route.phase) % 1
            const head = cyc < 0.52 ? (cyc / 0.52) * 0.77 : 0.77 + Math.sin(((cyc - 0.52) / 0.48) * Math.PI * 0.5) * 0.13
            drawThinWave(sctx, poly, head - 0.22, head, pal, 0.98 * fE, hE)
          } else if (branch.status === 'solved' && hE > 0.05) {
            const head = (animT * 0.12 + route.phase) % 1.15
            drawThinWave(sctx, poly, head - 0.24, head, pal, hE * fE, hE)
          }
        }

        // Closest-point gliding hover flare + micro anamorphic streak
        if (isHov && ptr.active) {
          drawPinpointStar(sctx, near.x, near.y, pal, 24, 2.3, 13, 0.96 * fE)
          drawAnamorphic(sctx, near.x, near.y, 76, pal.rgb, 0.34 * fE)
        }

        // Clean terminal pad ring + pinpoint star (no extra companion side dots!)
        const ex = poly.end.x
        const ey = poly.end.y
        drawTerminalRing(
          sctx,
          route.end.x,
          route.end.y,
          0.024,
          parX,
          parY,
          W,
          H,
          `rgba(${pal.rgb}, ${((0.68 + hE * 0.3) * fE).toFixed(3)})`,
          1.15 + hE * 0.4,
          true,
          branch.status === 'approval' || branch.status === 'takeover',
        )

        if (branch.status === 'approval') {
          const br = 0.5 + 0.5 * Math.sin(animT * 2.2 + route.phase * 6)
          drawTerminalRing(
            sctx,
            route.end.x,
            route.end.y,
            0.04 + br * 0.032,
            parX,
            parY,
            W,
            H,
            `rgba(${inks.brand}, ${((0.44 - br * 0.24 + hE * 0.24) * fE).toFixed(3)})`,
            0.95,
            false,
            false,
          )
          drawPinpointStar(sctx, ex, ey, pal, (22 + br * 6 + hE * 8) * scEnd, (2.5 + br * 0.5) * scEnd, (12 + br * 4) * scEnd, 0.95 * fE)
          drawAnamorphic(sctx, ex, ey, 68 * scEnd, pal.rgb, (0.2 + br * 0.12 + hE * 0.18) * fE)
        } else if (branch.status === 'takeover') {
          const pu = 0.5 + 0.5 * Math.sin(animT * 3.9 + route.phase * 5)
          drawTerminalRing(
            sctx,
            route.end.x,
            route.end.y,
            0.038 + pu * 0.042,
            parX,
            parY,
            W,
            H,
            `rgba(255, 107, 94, ${((0.62 - pu * 0.36 + hE * 0.2) * fE).toFixed(3)})`,
            1.1,
            false,
            false,
          )
          drawPinpointStar(sctx, ex, ey, pal, (26 + pu * 8 + hE * 9) * scEnd, (2.9 + pu * 0.5) * scEnd, (14 + pu * 4) * scEnd, 0.98 * fE)
          drawAnamorphic(sctx, ex, ey, 94 * scEnd, pal.rgb, (0.3 + pu * 0.16 + hE * 0.2) * fE)
        } else if (branch.status === 'solved') {
          drawPinpointStar(sctx, ex, ey, pal, (16 + hE * 8) * scEnd, (2.1 + hE * 0.5) * scEnd, (8 + hE * 5) * scEnd, (0.8 + hE * 0.2) * fE)
        } else if (branch.status !== 'paused') {
          drawPinpointStar(sctx, ex, ey, pal, (19 + hE * 9) * scEnd, (2.3 + hE * 0.6) * scEnd, (10 + hE * 5) * scEnd, (0.9 + hE * 0.1) * fE)
        }
      }

      // 4. Optical tilt-shift DOF bokeh + delicate bloom composite
      bctx.clearRect(0, 0, bw, bh)
      bctx.filter = 'blur(4.2px)'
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
      mainCtx.globalCompositeOperation = inks.bloom
      mainCtx.globalAlpha = inks.bloomAlpha
      mainCtx.drawImage(bloomC, 0, 0, W, H)
      mainCtx.restore()

      rafId = requestAnimationFrame(frame)
    }

    rafId = requestAnimationFrame(frame)

    return () => {
      cancelAnimationFrame(rafId)
      ro?.disconnect()
      window.removeEventListener('resize', resize)
      canvas.removeEventListener('pointermove', onPointerMove)
      canvas.removeEventListener('pointerleave', onPointerLeave)
      canvas.removeEventListener('click', onClick)
    }
  }, [])

  return <canvas ref={canvasRef} className="agt-cb-canvas" aria-label="Interactive AI agent circuit board" />
}
