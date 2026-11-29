// Photorealistic Blender-style Obsidian Macro 3D Architectural Brain Canvas:
// 6 extruded beveled 3D obsidian sector decks orbiting a live WebGL2 Helios AI
// Core pedestal, linked by strict 0°/45°/90° differential-pair optical buses,
// 3D volumetric monolith/prism knowledge nodes, elevated 3D parabolic fiber-optic
// connection arcs on focus/hover/query, smooth Blender-style 3D orbit/tilt/zoom,
// optical tilt-shift DOF bokeh and additive physical bloom.
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { Brain, BrainEdge, BrainNode } from '../../../domain/playbook'
import { CLASSES, RELATIONS, isInferred } from '../../../domain/playbook'
import { Button, Icon, Mono, Orb, OrbButton, Text, type IconName, type OrbState } from '../../ui'
import { buildDormantHighways, type BoardPoint } from './logic/agentCircuit'
import { groupOf, type GroupId } from './logic/brain'
import type {
  BrainArchitecture,
  BrainSector,
  PlacedNode,
} from './logic/brainArchitecture'
import {
  BRAIN_ARCH_CAM_2D,
  BRAIN_ARCH_CAM_3D,
  blendMacroCamera,
  projectArc3D,
  projectBoard3D,
  projectPoly3D,
  projectRect3D,
  samplePoly3D,
  type MacroCamera,
  type Projected3D,
  type ProjectedPoly3D,
} from './logic/macro3d'
import {
  createNeuralField,
  selectVisibleLabels,
  stepNeuralField,
  triggerBurst,
  type LabelCandidate,
  type NeuralField,
  type PulseKind,
} from './logic/neural'

const GROUP_ICON: Record<GroupId, IconName> = {
  place: 'building',
  knowledge: 'playbook',
  actor: 'team',
  topic: 'hash',
  equipment: 'device',
  guidance: 'workflows',
}
const DORMANT_HIGHWAYS = buildDormantHighways()
const DECK_Z_REST = 0.022
const DECK_Z_ACTIVE = 0.036

/** Monochrome architectural obsidian/platinum palette (matching Agents overview: silver at rest, Helios #DDF299 when active, #FF6B5E for alerts). */
const GROUP_PAL: Record<GroupId, { rgb: string; hot: string; dimRgb: string }> = {
  place: { rgb: '210, 214, 222', hot: '250, 252, 255', dimRgb: '148, 152, 162' },
  knowledge: { rgb: '216, 222, 214', hot: '252, 255, 248', dimRgb: '154, 160, 152' },
  actor: { rgb: '204, 210, 216', hot: '246, 250, 255', dimRgb: '144, 150, 158' },
  topic: { rgb: '218, 218, 212', hot: '254, 254, 248', dimRgb: '158, 158, 150' },
  equipment: { rgb: '208, 210, 216', hot: '248, 250, 254', dimRgb: '146, 148, 156' },
  guidance: { rgb: '212, 218, 212', hot: '250, 254, 248', dimRgb: '150, 156, 150' },
}

const HELIOS_LIME = { rgb: '221, 242, 153', hot: '255, 255, 248' }
const SILVER_MIST = { rgb: '204, 214, 224', hot: '248, 252, 255' }
const DANGER_PAL = { rgb: '255, 107, 94', hot: '255, 234, 228' }

type OrbitCameraState = {
  panX: number
  panY: number
  zoom: number
  yaw: number
  pitch: number
  centerX: number
}

type TickerLine = {
  id: number
  from: string
  rel: string
  to: string
  kind: PulseKind
}

const shortLabel = (label: string, max = 22) => (label.length > max ? `${label.slice(0, max - 1)}…` : label)

function strokePoly(ctx: CanvasRenderingContext2D, poly: ProjectedPoly3D) {
  const { pts } = poly
  if (pts.length < 2) return
  ctx.beginPath()
  ctx.moveTo(pts[0].x, pts[0].y)
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y)
  ctx.stroke()
}

function drawRoundedPill(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number) {
  ctx.beginPath()
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, radius)
  else ctx.rect(x, y, w, h)
}

function drawTerminalRing(
  ctx: CanvasRenderingContext2D,
  bx: number,
  by: number,
  bz: number,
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
  const c = projectBoard3D(bx, by, bz, cam, parX, parY, W, H)
  const pr = projectBoard3D(bx + rBoard, by, bz, cam, parX, parY, W, H)
  const pd = projectBoard3D(bx, by + rBoard, bz, cam, parX, parY, W, H)
  const rx = Math.max(1.4, Math.hypot(pr.x - c.x, pr.y - c.y))
  const ry = Math.max(0.9, Math.hypot(pd.x - c.x, pd.y - c.y))
  const ang = Math.atan2(pr.y - c.y, pr.x - c.x)

  ctx.save()
  ctx.translate(c.x, c.y)
  ctx.rotate(ang)
  if (fillHole) {
    ctx.fillStyle = 'rgba(7, 8, 10, 0.92)'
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
    ctx.ellipse(0, 0, rx * 1.55, ry * 1.55, 0, 0, Math.PI * 2)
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
  const sc = Math.max(0.7, Math.min(1.45, poly.endScale || 1))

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
  ctx.lineWidth = (3.4 + boost * 2.2) * sc
  ctx.stroke()

  const gCore = ctx.createLinearGradient(p0.x, p0.y, p1.x, p1.y)
  gCore.addColorStop(0, `rgba(${pal.rgb}, 0)`)
  gCore.addColorStop(0.42, `rgba(${pal.rgb}, ${(0.82 * alpha).toFixed(3)})`)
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
  g.addColorStop(0.24, `rgba(${pal.rgb}, ${(0.6 * alpha).toFixed(3)})`)
  g.addColorStop(0.56, `rgba(${pal.rgb}, ${(0.14 * alpha).toFixed(3)})`)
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
  ctx.fillRect(x - width, y - 1.8, width * 2, 3.6)
}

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
  const coronaR = r * (2.15 + exc * 1.1)
  const corona = ctx.createRadialGradient(x, y, r * 0.52, x, y, coronaR)
  corona.addColorStop(0, `rgba(${rimPal.rgb}, ${(0.26 + exc * 0.36).toFixed(3)})`)
  corona.addColorStop(0.5, `rgba(${HELIOS_LIME.rgb}, ${(0.07 + exc * 0.16).toFixed(3)})`)
  corona.addColorStop(1, 'rgba(221, 242, 153, 0)')
  ctx.fillStyle = corona
  ctx.beginPath()
  ctx.arc(x, y, coronaR, 0, Math.PI * 2)
  ctx.fill()

  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  const body = ctx.createRadialGradient(x - r * 0.32, y - r * 0.34, r * 0.08, x, y, r)
  body.addColorStop(0, '#2c3038')
  body.addColorStop(0.38, '#13151a')
  body.addColorStop(0.78, '#060709')
  body.addColorStop(1, `rgba(${rimPal.rgb}, ${(0.7 + exc * 0.28).toFixed(3)})`)
  ctx.fillStyle = body
  ctx.fill()

  ctx.save()
  ctx.clip()
  const drift = Math.sin(tSec * 0.9 + phase) * r * 0.2
  ctx.beginPath()
  ctx.moveTo(x - r * 1.1, y + drift + r * 0.15)
  ctx.bezierCurveTo(x - r * 0.35, y - r * 0.45 + drift, x + r * 0.35, y + r * 0.55 - drift, x + r * 1.1, y - r * 0.15 - drift)
  ctx.strokeStyle = `rgba(${HELIOS_LIME.rgb}, ${(0.22 + exc * 0.34).toFixed(3)})`
  ctx.lineWidth = Math.max(1.1, r * 0.34)
  ctx.stroke()

  ctx.beginPath()
  ctx.ellipse(x - r * 0.32, y - r * 0.34, r * 0.27, r * 0.13, -0.68, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.38)'
  ctx.fill()
  ctx.restore()

  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.strokeStyle = `rgba(${rimPal.hot}, ${(0.58 + exc * 0.38).toFixed(3)})`
  ctx.lineWidth = Math.max(0.95, r * 0.12)
  ctx.stroke()
  ctx.restore()
}

/**
 * Renders a Blender-style extruded 3D obsidian architectural prism / data monolith
 * rising vertically off its sector deck (`z0 -> z1`), automatically shading the
 * camera-facing vertical walls and top specular bevel at any orbit yaw angle.
 */
function drawExtrudedPrism3D(
  ctx: CanvasRenderingContext2D,
  bx: number,
  by: number,
  halfSize: number,
  z0: number,
  z1: number,
  cam: MacroCamera,
  parX: number,
  parY: number,
  W: number,
  H: number,
  rimPal: { rgb: string; hot: string },
  activeEnergy: number,
  flagged: boolean,
  staffOnly: boolean,
) {
  const bot = projectRect3D(bx - halfSize, by - halfSize, bx + halfSize, by + halfSize, z0, cam, parX, parY, W, H)
  const top = projectRect3D(bx - halfSize, by - halfSize, bx + halfSize, by + halfSize, z1, cam, parX, parY, W, H)
  const centerDepth = (bot[0].depth + bot[1].depth + bot[2].depth + bot[3].depth) * 0.25

  // Draw the two camera-facing extruded side faces (edges closer to camera than center)
  const sides: { i: number; j: number; depth: number; light: number }[] = []
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4
    const edgeDepth = (bot[i].depth + bot[j].depth) * 0.5
    if (edgeDepth <= centerDepth + 0.002) {
      // Studio key light from upper-left gives each wall subtle tonal separation
      const light = i === 3 || i === 0 ? 1 : 0.6
      sides.push({ i, j, depth: edgeDepth, light })
    }
  }
  sides.sort((a, b) => b.depth - a.depth)

  for (const s of sides) {
    const b0 = bot[s.i]
    const b1 = bot[s.j]
    const t1 = top[s.j]
    const t0 = top[s.i]
    ctx.beginPath()
    ctx.moveTo(b0.x, b0.y)
    ctx.lineTo(b1.x, b1.y)
    ctx.lineTo(t1.x, t1.y)
    ctx.lineTo(t0.x, t0.y)
    ctx.closePath()

    const g = ctx.createLinearGradient(t0.x, t0.y, b0.x, b0.y)
    if (flagged) {
      g.addColorStop(0, `rgba(118, 36, 32, ${(0.88 * s.light).toFixed(3)})`)
      g.addColorStop(1, 'rgba(24, 10, 11, 0.94)')
    } else if (activeEnergy > 0.2) {
      g.addColorStop(0, `rgba(74, 86, 54, ${(0.9 * s.light).toFixed(3)})`)
      g.addColorStop(1, 'rgba(14, 16, 15, 0.94)')
    } else {
      const topTone = s.light > 0.8 ? '#272a32' : '#181a20'
      const botTone = s.light > 0.8 ? '#111318' : '#0a0b0e'
      g.addColorStop(0, topTone)
      g.addColorStop(1, botTone)
    }
    ctx.fillStyle = g
    ctx.fill()
    ctx.strokeStyle = `rgba(${rimPal.rgb}, ${(0.18 + activeEnergy * 0.35).toFixed(3)})`
    ctx.lineWidth = 0.6
    ctx.stroke()
  }

  // Top beveled facet
  ctx.beginPath()
  ctx.moveTo(top[0].x, top[0].y)
  ctx.lineTo(top[1].x, top[1].y)
  ctx.lineTo(top[2].x, top[2].y)
  ctx.lineTo(top[3].x, top[3].y)
  ctx.closePath()

  const topG = ctx.createLinearGradient(top[0].x, top[0].y, top[2].x, top[2].y)
  if (flagged) {
    topG.addColorStop(0, 'rgba(255, 134, 122, 0.92)')
    topG.addColorStop(1, 'rgba(164, 46, 38, 0.9)')
  } else if (activeEnergy > 0.25) {
    topG.addColorStop(0, `rgba(${HELIOS_LIME.hot}, ${(0.8 + activeEnergy * 0.18).toFixed(3)})`)
    topG.addColorStop(1, `rgba(${HELIOS_LIME.rgb}, ${(0.5 + activeEnergy * 0.35).toFixed(3)})`)
  } else if (staffOnly) {
    topG.addColorStop(0, '#2b2d34')
    topG.addColorStop(1, '#16171c')
  } else {
    topG.addColorStop(0, '#363b45')
    topG.addColorStop(0.55, '#1d2027')
    topG.addColorStop(1, '#111318')
  }
  ctx.fillStyle = topG
  ctx.fill()

  ctx.save()
  if (staffOnly && !flagged && activeEnergy < 0.25) ctx.setLineDash([2.2, 2.2])
  ctx.strokeStyle = `rgba(${flagged ? DANGER_PAL.hot : activeEnergy > 0.2 ? HELIOS_LIME.hot : rimPal.rgb}, ${(flagged || activeEnergy > 0.2 ? 0.92 : staffOnly ? 0.32 : 0.62).toFixed(3)})`
  ctx.lineWidth = flagged || activeEnergy > 0.2 ? 1.15 : 0.8
  ctx.stroke()
  ctx.restore()
}

/**
 * Renders one of the 6 extruded Blender-style architectural Obsidian Sector Slabs
 * (drop shadow, directional shaded extruded vertical walls, top brushed obsidian
 * glass plate, recessed sub-bays, machined corner vias, and beveled rim light).
 */
function drawSectorDeck3D(
  ctx: CanvasRenderingContext2D,
  sector: BrainSector,
  deckZ: number,
  isFocused: boolean,
  isHovered: boolean,
  dimmed: boolean,
  cam: MacroCamera,
  parX: number,
  parY: number,
  W: number,
  H: number,
  tBoard: (p: BoardPoint) => BoardPoint,
) {
  const p00 = tBoard({ x: sector.x0, y: sector.y0 })
  const p11 = tBoard({ x: sector.x1, y: sector.y1 })
  const x0 = Math.min(p00.x, p11.x)
  const x1 = Math.max(p00.x, p11.x)
  const y0 = Math.min(p00.y, p11.y)
  const y1 = Math.max(p00.y, p11.y)

  const bot = projectRect3D(x0, y0, x1, y1, 0, cam, parX, parY, W, H)
  const top = projectRect3D(x0, y0, x1, y1, deckZ, cam, parX, parY, W, H)
  const center = projectBoard3D((x0 + x1) * 0.5, (y0 + y1) * 0.5, 0, cam, parX, parY, W, H)
  const pal = isFocused ? HELIOS_LIME : GROUP_PAL[sector.id]
  const alphaMult = dimmed ? 0.34 : 1

  ctx.save()
  ctx.globalAlpha = alphaMult

  // 1. Soft studio ambient-occlusion contact shadow directly on the z = 0 motherboard
  const shadow = projectRect3D(x0 - 0.014, y0 + 0.012, x1 + 0.02, y1 + 0.026, 0, cam, parX, parY, W, H)
  ctx.beginPath()
  ctx.moveTo(shadow[0].x, shadow[0].y)
  ctx.lineTo(shadow[1].x, shadow[1].y)
  ctx.lineTo(shadow[2].x, shadow[2].y)
  ctx.lineTo(shadow[3].x, shadow[3].y)
  ctx.closePath()
  ctx.fillStyle = 'rgba(0, 0, 0, 0.58)'
  ctx.fill()

  // 2. Extruded 3D vertical architectural slab walls (only camera-facing faces)
  const visibleWalls: { i: number; j: number; depth: number; light: number }[] = []
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4
    const edgeDepth = (bot[i].depth + bot[j].depth) * 0.5
    if (edgeDepth <= center.depth + 0.02) {
      const light = i === 3 || i === 0 ? 1.0 : 0.65
      visibleWalls.push({ i, j, depth: edgeDepth, light })
    }
  }
  visibleWalls.sort((a, b) => b.depth - a.depth)

  for (const w of visibleWalls) {
    const b0 = bot[w.i]
    const b1 = bot[w.j]
    const t1 = top[w.j]
    const t0 = top[w.i]
    ctx.beginPath()
    ctx.moveTo(b0.x, b0.y)
    ctx.lineTo(b1.x, b1.y)
    ctx.lineTo(t1.x, t1.y)
    ctx.lineTo(t0.x, t0.y)
    ctx.closePath()
    const wg = ctx.createLinearGradient(t0.x, t0.y, b0.x, b0.y)
    if (isFocused) {
      wg.addColorStop(0, w.light > 0.8 ? '#2b3026' : '#1b1f19')
      wg.addColorStop(1, '#090a0c')
    } else {
      wg.addColorStop(0, w.light > 0.8 ? '#22252d' : '#15171d')
      wg.addColorStop(1, '#08090c')
    }
    ctx.fillStyle = wg
    ctx.fill()
    ctx.strokeStyle = isFocused
      ? 'rgba(221, 242, 153, 0.24)'
      : 'rgba(255, 255, 255, 0.08)'
    ctx.lineWidth = 0.8
    ctx.stroke()
  }

  // 3. Top brushed anodized obsidian slab face
  ctx.beginPath()
  ctx.moveTo(top[0].x, top[0].y)
  ctx.lineTo(top[1].x, top[1].y)
  ctx.lineTo(top[2].x, top[2].y)
  ctx.lineTo(top[3].x, top[3].y)
  ctx.closePath()

  const topGrad = ctx.createLinearGradient(top[0].x, top[0].y, top[2].x, top[2].y)
  if (isFocused) {
    topGrad.addColorStop(0, 'rgba(34, 38, 34, 0.92)')
    topGrad.addColorStop(0.55, 'rgba(20, 22, 24, 0.92)')
    topGrad.addColorStop(1, 'rgba(13, 14, 17, 0.94)')
  } else if (isHovered) {
    topGrad.addColorStop(0, 'rgba(32, 35, 42, 0.92)')
    topGrad.addColorStop(0.6, 'rgba(19, 20, 25, 0.92)')
    topGrad.addColorStop(1, 'rgba(12, 13, 16, 0.94)')
  } else {
    topGrad.addColorStop(0, 'rgba(26, 28, 34, 0.88)')
    topGrad.addColorStop(0.55, 'rgba(16, 17, 21, 0.9)')
    topGrad.addColorStop(1, 'rgba(10, 11, 14, 0.92)')
  }
  ctx.fillStyle = topGrad
  ctx.fill()

  // Crisp 1px top architectural bezel rim (catches Helios lime when focused)
  ctx.strokeStyle = isFocused
    ? 'rgba(221, 242, 153, 0.62)'
    : isHovered
      ? `rgba(${pal.rgb}, 0.48)`
      : 'rgba(255, 255, 255, 0.13)'
  ctx.lineWidth = isFocused ? 1.4 : isHovered ? 1.15 : 0.9
  ctx.stroke()

  // 4. Recessed architectural sub-bays etched cleanly onto the deck surface
  for (const bay of sector.bays) {
    const bp0 = tBoard({ x: bay.x0, y: bay.y0 })
    const bp1 = tBoard({ x: bay.x1, y: bay.y1 })
    const bx0 = Math.min(bp0.x, bp1.x)
    const bx1 = Math.max(bp0.x, bp1.x)
    const by0 = Math.min(bp0.y, bp1.y)
    const by1 = Math.max(bp0.y, bp1.y)
    const bq = projectRect3D(bx0, by0, bx1, by1, deckZ + 0.001, cam, parX, parY, W, H)

    ctx.beginPath()
    ctx.moveTo(bq[0].x, bq[0].y)
    ctx.lineTo(bq[1].x, bq[1].y)
    ctx.lineTo(bq[2].x, bq[2].y)
    ctx.lineTo(bq[3].x, bq[3].y)
    ctx.closePath()
    ctx.fillStyle = bay.id === 'equipment:attention' ? 'rgba(255, 107, 94, 0.065)' : 'rgba(255, 255, 255, 0.022)'
    ctx.fill()
    ctx.strokeStyle = bay.id === 'equipment:attention' ? 'rgba(255, 107, 94, 0.26)' : 'rgba(255, 255, 255, 0.068)'
    ctx.lineWidth = 0.75
    ctx.stroke()

    // Laser-etched monospace sub-bay title tucked cleanly at the sub-bay top-left corner
    const lblPt = projectBoard3D(bx0 + 0.014, by0 + 0.022, deckZ + 0.002, cam, parX, parY, W, H)
    const fontSize = Math.max(7.2, Math.min(10, 8.2 * lblPt.scale))
    if (fontSize >= 7.2) {
      ctx.font = `500 ${fontSize.toFixed(1)}px "Geist Mono", ui-monospace, monospace`
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = bay.id === 'equipment:attention'
        ? 'rgba(255, 148, 138, 0.78)'
        : isFocused
          ? 'rgba(221, 242, 153, 0.76)'
          : 'rgba(196, 204, 216, 0.56)'
      ctx.fillText(`${bay.label.toUpperCase()} · ${bay.count}`, lblPt.x, lblPt.y)
    }
  }

  // 5. Machined corner hardware micro-pins + glowing optical bus port socket
  const inset = 0.022
  const corners: BoardPoint[] = [
    { x: x0 + inset, y: y0 + inset },
    { x: x1 - inset, y: y0 + inset },
    { x: x1 - inset, y: y1 - inset },
    { x: x0 + inset, y: y1 - inset },
  ]
  for (const c of corners) {
    const p = projectBoard3D(c.x, c.y, deckZ + 0.001, cam, parX, parY, W, H)
    ctx.fillStyle = isFocused ? 'rgba(221, 242, 153, 0.52)' : 'rgba(255, 255, 255, 0.16)'
    ctx.beginPath()
    ctx.arc(p.x, p.y, Math.max(1.0, 1.5 * p.scale), 0, Math.PI * 2)
    ctx.fill()
  }

  const portBoard = tBoard(sector.port)
  drawTerminalRing(
    ctx,
    portBoard.x,
    portBoard.y,
    deckZ + 0.001,
    0.018,
    cam,
    parX,
    parY,
    W,
    H,
    `rgba(${pal.rgb}, ${isFocused ? '0.92' : '0.45'})`,
    isFocused ? 1.25 : 0.9,
    true,
    isFocused,
  )

  ctx.restore()
}

function priorityOf(
  node: BrainNode,
  selectedId: string | null,
  hoverId: string | null,
  hoverNeighbors: Set<string>,
  flagged: Set<string>,
  activeGroup: GroupId | null,
): number {
  if (node.id === selectedId) return 100
  if (node.id === hoverId) return 96
  if (hoverNeighbors.has(node.id)) return 78
  const inFocusGroup = activeGroup && groupOf(node.class) === activeGroup
  if (node.class === 'city') return inFocusGroup ? 72 : 66
  if (node.class === 'property') return inFocusGroup ? 68 : 58
  if (node.class === 'team') return inFocusGroup ? 62 : 44
  if (node.class === 'topic') return inFocusGroup ? 64 : 46
  if (flagged.has(node.id)) return 52
  if (node.class === 'unit') return inFocusGroup ? 54 : 34
  if (node.class === 'rule' || node.class === 'workflow') return inFocusGroup ? 44 : 20
  return inFocusGroup ? 36 : 12
}

export type BrainGraphProps = {
  brain: Brain
  architecture: BrainArchitecture
  /** The nodes that stay lit; null: all of them. */
  lit: Set<string> | null
  /** Currently selected single node / place id. */
  selectedId: string | null
  /** Currently focused logical sector group (null = full 6-sector overview). */
  activeGroup: GroupId | null
  /** Nodes a finding says to check. */
  flagged: Set<string>
  /** True when the right glass drawer is open (shifts 3D viewport center smoothly left). */
  drawerOpen: boolean
  /** True when the central Helios Ask Brain panel is active. */
  askOpen: boolean
  /** State of the central WebGL2 Helios orb. */
  orbState: OrbState
  /** Incremented to fire an outward Helios pulse wave from the core. */
  pulseSignal: number
  onSelectNode: (id: string | null) => void
  onSelectGroup: (group: GroupId | null) => void
  onOpenAsk: () => void
}

export function BrainGraph({
  brain,
  architecture,
  lit,
  selectedId,
  activeGroup,
  flagged,
  drawerOpen,
  askOpen,
  orbState,
  pulseSignal,
  onSelectNode,
  onSelectGroup,
  onOpenAsk,
}: BrainGraphProps) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const coreOrbRef = useRef<HTMLDivElement>(null)
  const sectorCardRefs = useRef<Record<string, HTMLButtonElement | null>>({})

  const nodeById = useMemo(() => new Map(brain.nodes.map((n) => [n.id, n])), [brain.nodes])

  const [hoverId, setHoverId] = useState<string | null>(null)
  const [hoverGroup, setHoverGroup] = useState<GroupId | null>(null)
  const [streaming, setStreaming] = useState(true)
  const [is3D, setIs3D] = useState(true)
  const [dragging, setDragging] = useState(false)
  const [ticker, setTicker] = useState<TickerLine | null>(null)

  const hoverIdRef = useRef<string | null>(null)
  const hoverGroupRef = useRef<GroupId | null>(null)
  const selectedIdRef = useRef<string | null>(selectedId)
  const activeGroupRef = useRef<GroupId | null>(activeGroup)
  const litRef = useRef<Set<string> | null>(lit)
  const flaggedRef = useRef<Set<string>>(flagged)
  const streamingRef = useRef<boolean>(streaming)
  const tiltTargetRef = useRef<number>(1)
  const tiltRef = useRef<number>(1)
  const pulseFlashRef = useRef<number>(0)

  const defaultCam = (open: boolean): OrbitCameraState => ({
    panX: 0,
    panY: 0,
    zoom: open ? 0.78 : 0.96,
    yaw: BRAIN_ARCH_CAM_3D.yaw,
    pitch: BRAIN_ARCH_CAM_3D.pitch,
    centerX: open ? 0.35 : 0.5,
  })

  const camRef = useRef<OrbitCameraState>(defaultCam(drawerOpen))
  const targetCamRef = useRef<OrbitCameraState>(defaultCam(drawerOpen))
  const sizeRef = useRef<{ w: number; h: number }>({ w: 960, h: 680 })
  const dragRef = useRef<{ x: number; y: number; moved: boolean; mode: 'orbit' | 'pan' } | null>(null)
  const ptrRef = useRef({ x: 480, y: 340, smoothX: 480, smoothY: 340, active: false })
  const parRef = useRef({ x: 0, y: 0 })
  const hitNodesRef = useRef<Map<string, { x: number; y: number; r: number; depth: number }>>(new Map())
  const hitSectorsRef = useRef<Map<GroupId, [Projected3D, Projected3D, Projected3D, Projected3D]>>(new Map())
  const fieldRef = useRef<NeuralField>(createNeuralField(brain.nodes, brain.edges))

  useEffect(() => {
    hoverIdRef.current = hoverId
  }, [hoverId])
  useEffect(() => {
    hoverGroupRef.current = hoverGroup
  }, [hoverGroup])
  useEffect(() => {
    selectedIdRef.current = selectedId
  }, [selectedId])
  useEffect(() => {
    activeGroupRef.current = activeGroup
  }, [activeGroup])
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
    if (pulseSignal > 0) {
      pulseFlashRef.current = 1
      const field = fieldRef.current
      const seed = selectedIdRef.current ?? field.landmarks[0]
      if (seed) triggerBurst(field, seed, { lit: litRef.current, kind: 'focus', hops: 2, maxFanout: 14 })
    }
  }, [pulseSignal])

  useEffect(() => {
    const field = createNeuralField(brain.nodes, brain.edges)
    fieldRef.current = field
    if (selectedId && field.adj.has(selectedId)) {
      triggerBurst(field, selectedId, { lit: litRef.current, kind: 'focus', hops: 2, maxFanout: 14 })
    }
  }, [brain.nodes, brain.edges, selectedId])

  // Smooth camera flight whenever activeGroup, selectedId, or drawerOpen changes
  useEffect(() => {
    const cx = drawerOpen ? 0.35 : 0.5
    if (selectedId) {
      const placed = architecture.placed.get(selectedId)
      if (placed) {
        const sector = architecture.sectorById.get(placed.group)
        const targetX = sector ? -(placed.board.x * 0.55 + sector.cx * 0.45) : -placed.board.x
        const targetY = sector ? -(placed.board.y * 0.55 + sector.cy * 0.45) : -placed.board.y
        targetCamRef.current = {
          ...targetCamRef.current,
          panX: targetX,
          panY: targetY,
          zoom: drawerOpen ? 1.32 : 1.48,
          centerX: cx,
        }
        triggerBurst(fieldRef.current, selectedId, { lit, kind: 'focus', energy: 1, hops: 2, maxFanout: 16, stayInLit: Boolean(lit) })
        return
      }
    }
    if (activeGroup) {
      const sector = architecture.sectorById.get(activeGroup)
      if (sector) {
        targetCamRef.current = {
          ...targetCamRef.current,
          panX: -sector.cx * 0.85,
          panY: -sector.cy * 0.85,
          zoom: drawerOpen ? 1.34 : 1.52,
          yaw: sector.cx < 0 ? -0.14 : 0.14,
          pitch: 0.64,
          centerX: cx,
        }
        return
      }
    }
    targetCamRef.current = {
      ...targetCamRef.current,
      panX: 0,
      panY: 0,
      zoom: drawerOpen ? 0.78 : 0.96,
      yaw: BRAIN_ARCH_CAM_3D.yaw,
      pitch: BRAIN_ARCH_CAM_3D.pitch,
      centerX: cx,
    }
  }, [activeGroup, selectedId, drawerOpen, architecture, lit])

  // Live bus telemetry ticker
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
    const timer = window.setInterval(syncTicker, 880)
    return () => window.clearInterval(timer)
  }, [nodeById])

  function fireWave() {
    pulseFlashRef.current = 1
    const field = fieldRef.current
    const origin = selectedId && field.adj.has(selectedId) ? selectedId : field.landmarks[0]
    if (origin && field.adj.has(origin)) {
      triggerBurst(field, origin, { lit, kind: 'focus', energy: 1, hops: 3, maxFanout: 18, stayInLit: Boolean(lit) })
    }
  }

  function zoomBy(factor: number) {
    const prev = targetCamRef.current
    targetCamRef.current = { ...prev, zoom: Math.min(3.2, Math.max(0.68, prev.zoom * factor)) }
  }

  function resetCamera() {
    targetCamRef.current = defaultCam(drawerOpen)
  }

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      zoomBy(event.deltaY < 0 ? 1.13 : 1 / 1.13)
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })
    return () => canvas.removeEventListener('wheel', onWheel)
  }, [])

  // ---- Main 60fps Blender-style 3D Obsidian Architectural Pipeline ---------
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

    let W = 960
    let H = 680
    let dpr = Math.min(2, window.devicePixelRatio || 1)
    let bw = 480
    let bh = 340
    let qw = 268
    let qh = 190

    const resize = () => {
      const rect = wrap.getBoundingClientRect()
      W = Math.max(320, Math.round(rect.width || 960))
      H = Math.max(320, Math.round(rect.height || 680))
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
      mctx.translate(bw * 0.5, bh * 0.5)
      mctx.rotate(-0.08)
      const span = bh * 1.4
      const g = mctx.createLinearGradient(0, -span * 0.56, 0, span * 0.58)
      g.addColorStop(0.0, 'rgba(255,255,255,0.78)')
      g.addColorStop(0.18, 'rgba(255,255,255,0.28)')
      g.addColorStop(0.32, 'rgba(255,255,255,0)')
      g.addColorStop(0.8, 'rgba(255,255,255,0)')
      g.addColorStop(0.95, 'rgba(255,255,255,0.22)')
      g.addColorStop(1.0, 'rgba(255,255,255,0.38)')
      mctx.fillStyle = g
      mctx.fillRect(-bw, -span, bw * 2, span * 2)
      mctx.restore()
    }

    resize()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null
    ro?.observe(wrap)

    let rafId = 0
    let lastTs = performance.now()
    let animT = 0

    const renderFrame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000))
      lastTs = now
      const tSec = now / 1000

      if (!reducedMotion && streamingRef.current) animT += dt
      pulseFlashRef.current = Math.max(0, pulseFlashRef.current - dt * 1.15)

      const ptr = ptrRef.current
      const lf = reducedMotion ? 0.35 : 1 - Math.exp(-8.5 * dt)
      ptr.smoothX += (ptr.x - ptr.smoothX) * lf
      ptr.smoothY += (ptr.y - ptr.smoothY) * lf

      const tpx = reducedMotion || !ptr.active ? 0 : (ptr.smoothX / Math.max(1, W) - 0.5) * 2
      const tpy = reducedMotion || !ptr.active ? 0 : (ptr.smoothY / Math.max(1, H) - 0.5) * 2
      const pr = 1 - Math.exp(-4.5 * dt)
      parRef.current.x += (tpx - parRef.current.x) * pr
      parRef.current.y += (tpy - parRef.current.y) * pr

      // Smooth spring camera interpolation
      const cCur = camRef.current
      const cTgt = targetCamRef.current
      const cLerp = reducedMotion ? 1 : 1 - Math.exp(-7.2 * dt)
      cCur.panX += (cTgt.panX - cCur.panX) * cLerp
      cCur.panY += (cTgt.panY - cCur.panY) * cLerp
      cCur.zoom += (cTgt.zoom - cCur.zoom) * cLerp
      cCur.yaw += (cTgt.yaw - cCur.yaw) * cLerp
      cCur.pitch += (cTgt.pitch - cCur.pitch) * cLerp
      cCur.centerX += (cTgt.centerX - cCur.centerX) * cLerp

      if (reducedMotion) {
        tiltRef.current = tiltTargetRef.current
      } else {
        tiltRef.current += (tiltTargetRef.current - tiltRef.current) * (1 - Math.exp(-7 * dt))
        stepNeuralField(fieldRef.current, dt, {
          lit: litRef.current,
          flagged: flaggedRef.current,
          ambient: streamingRef.current,
        })
      }

      const tilt = tiltRef.current
      const active3DCam: MacroCamera = {
        ...BRAIN_ARCH_CAM_3D,
        yaw: cCur.yaw,
        pitch: cCur.pitch,
        centerX: cCur.centerX,
        centerY: 0.55,
      }
      const active2DCam: MacroCamera = {
        ...BRAIN_ARCH_CAM_2D,
        centerX: cCur.centerX,
        centerY: 0.54,
      }
      const macroCam = blendMacroCamera(active2DCam, active3DCam, tilt)
      const parX = parRef.current.x * tilt
      const parY = parRef.current.y * tilt

      const tBoard = (p: BoardPoint): BoardPoint => ({
        x: (p.x + cCur.panX) * cCur.zoom,
        y: (p.y + cCur.panY) * cCur.zoom,
      })

      const curLit = litRef.current
      const curSelected = selectedIdRef.current
      const curHover = hoverIdRef.current
      const curGroup = activeGroupRef.current
      const curHoverGroup = hoverGroupRef.current
      const curFlagged = flaggedRef.current
      const field = fieldRef.current

      const hoverNeighbors = curHover ? (architecture.neighbors.get(curHover) ?? new Set<string>()) : new Set<string>()
      const hasFocusFilter = curLit !== null || curGroup !== null || curHover !== null

      const isNodeHighlighted = (node: BrainNode) => {
        if (curHover) return node.id === curHover || hoverNeighbors.has(node.id)
        if (curLit) return curLit.has(node.id)
        if (curGroup) return groupOf(node.class) === curGroup
        return true
      }

      // Sync Central WebGL2 Helios AI Core Orb position in 3D space
      const coreBoard = tBoard(architecture.core)
      const corePad = projectBoard3D(coreBoard.x, coreBoard.y, 0, macroCam, parX, parY, W, H)
      const coreTop = projectBoard3D(coreBoard.x, coreBoard.y, 0.068 * tilt, macroCam, parX, parY, W, H)
      if (coreOrbRef.current) {
        const orbSc = Math.max(0.68, Math.min(1.22, coreTop.scale))
        coreOrbRef.current.style.transform = `translate(${coreTop.x.toFixed(1)}px, ${coreTop.y.toFixed(1)}px) translate(-50%, -50%) scale(${orbSc.toFixed(3)})`
        const off = coreTop.x < -80 || coreTop.x > W + 80 || coreTop.y < -80 || coreTop.y > H + 80
        coreOrbRef.current.style.opacity = off ? '0' : '1'
      }

      // Sync floating glass Sector Header cards cleanly to each 3D slab's outer corner
      const nextHitSectors = new Map<GroupId, [Projected3D, Projected3D, Projected3D, Projected3D]>()
      for (const sector of architecture.sectors) {
        const isSectorActive = curGroup === sector.id || curHoverGroup === sector.id
        const deckZ = (isSectorActive ? DECK_Z_ACTIVE : DECK_Z_REST) * tilt
        const anchorBoard = tBoard(sector.headerAnchor)
        const ap = projectBoard3D(anchorBoard.x, anchorBoard.y, deckZ + 0.012 * tilt, macroCam, parX, parY, W, H)
        const el = sectorCardRefs.current[sector.id]
        if (el) {
          el.style.transform = `translate(${ap.x.toFixed(1)}px, ${ap.y.toFixed(1)}px) translate(-4%, -92%)`
        }
        const p00 = tBoard({ x: sector.x0, y: sector.y0 })
        const p11 = tBoard({ x: sector.x1, y: sector.y1 })
        nextHitSectors.set(
          sector.id,
          projectRect3D(Math.min(p00.x, p11.x), Math.min(p00.y, p11.y), Math.max(p00.x, p11.x), Math.max(p00.y, p11.y), deckZ, macroCam, parX, parY, W, H),
        )
      }
      hitSectorsRef.current = nextHitSectors

      // ---- PASS 1: SHARP PHOTOREALISTIC 3D ARCHITECTURAL SCENE --------------
      sctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      sctx.clearRect(0, 0, W, H)

      // 1a. Cursor-following #DDF299 obsidian studio lantern
      const mx = ptr.smoothX
      const my = ptr.smoothY
      const ptrA = ptr.active ? 1 : 0.24
      const lantern = sctx.createRadialGradient(mx, my, 0, mx, my, 320)
      lantern.addColorStop(0, `rgba(221, 242, 153, ${(0.095 * ptrA).toFixed(3)})`)
      lantern.addColorStop(0.45, `rgba(221, 242, 153, ${(0.028 * ptrA).toFixed(3)})`)
      lantern.addColorStop(1, 'rgba(221, 242, 153, 0)')
      sctx.fillStyle = lantern
      sctx.fillRect(0, 0, W, H)

      // Soft board light pool directly beneath the central Helios AI Core
      const poolR = 220 * Math.max(0.75, Math.min(1.4, corePad.scale))
      const orbPool = sctx.createRadialGradient(corePad.x, corePad.y, 10, corePad.x, corePad.y, poolR)
      orbPool.addColorStop(0, `rgba(221, 242, 153, ${(0.18 + pulseFlashRef.current * 0.16).toFixed(3)})`)
      orbPool.addColorStop(0.45, 'rgba(221, 242, 153, 0.042)')
      orbPool.addColorStop(1, 'rgba(221, 242, 153, 0)')
      sctx.fillStyle = orbPool
      sctx.fillRect(0, 0, W, H)

      // 1b. Dormant monochrome 0°/45°/90° PCB substrate highways (z = 0)
      sctx.lineCap = 'round'
      sctx.lineJoin = 'miter'
      sctx.miterLimit = 4
      for (const bg of DORMANT_HIGHWAYS) {
        const pts = bg.pts.map(tBoard)
        const poly = projectPoly3D(pts, macroCam, parX, parY, W, H, 0)
        sctx.strokeStyle = `rgba(255, 255, 255, ${(bg.alpha * 0.8).toFixed(3)})`
        sctx.lineWidth = 0.72 * Math.max(0.65, Math.min(1.25, poly.endScale))
        strokePoly(sctx, poly)
      }

      // 1c. Sculpted concentric obsidian socket rings under the Central Helios AI Core
      drawTerminalRing(sctx, coreBoard.x, coreBoard.y, 0, 0.145 * cCur.zoom, macroCam, parX, parY, W, H, 'rgba(255, 255, 255, 0.12)', 1.0, false, false)
      drawTerminalRing(sctx, coreBoard.x, coreBoard.y, 0, 0.105 * cCur.zoom, macroCam, parX, parY, W, H, 'rgba(221, 242, 153, 0.42)', 1.2, true, true)
      if (!reducedMotion && streamingRef.current) {
        for (const offset of [0, 0.5]) {
          const w = (tSec * 0.36 + offset) % 1
          const wa = Math.pow(1 - w, 1.7) * (0.32 + pulseFlashRef.current * 0.34)
          drawTerminalRing(
            sctx,
            coreBoard.x,
            coreBoard.y,
            0,
            (0.095 + w * 0.16) * cCur.zoom,
            macroCam,
            parX,
            parY,
            W,
            H,
            `rgba(221, 242, 153, ${wa.toFixed(3)})`,
            1.0,
            false,
            false,
          )
        }
      }

      // 1d. Strict Octilinear Differential-Pair Core Optical Buses (z = 0.002)
      for (const bus of architecture.buses) {
        const pts = bus.pts.map(tBoard)
        const comp = bus.companion.map(tBoard)
        const poly = projectPoly3D(pts, macroCam, parX, parY, W, H, 0.002)
        const compPoly = projectPoly3D(comp, macroCam, parX, parY, W, H, 0.002)
        const touchesGroup =
          (curGroup !== null && (bus.from === curGroup || bus.to === curGroup)) ||
          (curHoverGroup !== null && (bus.from === curHoverGroup || bus.to === curHoverGroup))
        const dimmed = (curGroup !== null && !touchesGroup && !curLit) || false
        const fE = dimmed ? 0.16 : 1
        const hE = touchesGroup ? 1 : 0
        const pal = bus.primary || touchesGroup ? HELIOS_LIME : SILVER_MIST
        const sc = Math.max(0.7, Math.min(1.4, poly.endScale))

        // Companion hairline
        sctx.strokeStyle = `rgba(${pal.rgb}, ${((bus.primary ? 0.16 : 0.09) + hE * 0.32) * fE})`
        sctx.lineWidth = (0.68 + hE * 0.25) * sc
        strokePoly(sctx, compPoly)

        // Hero bus hairline + subtle glow
        if (bus.primary || touchesGroup) {
          sctx.strokeStyle = `rgba(${pal.rgb}, ${((0.18 + hE * 0.28) * fE).toFixed(3)})`
          sctx.lineWidth = (3.0 + hE * 2.2) * sc
          strokePoly(sctx, poly)
        }
        sctx.strokeStyle = `rgba(${pal.rgb}, ${(((bus.primary ? 0.44 : 0.22) + hE * 0.48) * fE).toFixed(3)})`
        sctx.lineWidth = ((bus.primary ? 1.05 : 0.8) + hE * 0.45) * sc
        strokePoly(sctx, poly)

        // Flowing Helios laser waves carrying company knowledge straight into the AI Core
        if (!reducedMotion && streamingRef.current && (bus.primary || touchesGroup)) {
          const waves = touchesGroup ? 2 : 1
          for (let w = 0; w < waves; w++) {
            const head = (animT * bus.speed + bus.phase + w * 0.5) % 1.25
            drawThinLaserWave(sctx, poly, head - 0.28, head, HELIOS_LIME, (0.84 + hE * 0.16) * fE, hE * 0.7)
          }
        }
      }

      // 1e. Depth-sorted 3D Extruded Architectural Sector Slabs (back-to-front!)
      const orderedSectors = [...architecture.sectors]
        .map((sector) => {
          const cb = tBoard({ x: sector.cx, y: sector.cy })
          const pr = projectBoard3D(cb.x, cb.y, 0, macroCam, parX, parY, W, H)
          return { sector, depth: pr.depth }
        })
        .sort((a, b) => b.depth - a.depth)

      const sectorDeckZ = new Map<GroupId, number>()
      for (const { sector } of orderedSectors) {
        const isFocused = curGroup === sector.id
        const isHovered = curHoverGroup === sector.id
        const dimmed = curGroup !== null && !isFocused && !curLit
        const deckZ = (isFocused || isHovered ? DECK_Z_ACTIVE : DECK_Z_REST) * tilt
        sectorDeckZ.set(sector.id, deckZ)
        drawSectorDeck3D(sctx, sector, deckZ, isFocused, isHovered, dimmed, macroCam, parX, parY, W, H, tBoard)
      }

      // 1f. Pre-project all placed node bases and elevated tops
      const baseProj = new Map<string, Projected3D>()
      const topProj = new Map<string, Projected3D>()
      const nextHitNodes = new Map<string, { x: number; y: number; r: number; depth: number }>()

      for (const node of brain.nodes) {
        const p = architecture.placed.get(node.id)
        if (!p) continue
        const deckZ = sectorDeckZ.get(p.group) ?? DECK_Z_REST * tilt
        const isSel = node.id === curSelected
        const isHov = node.id === curHover
        const exc = reducedMotion ? 0 : (field.excitation.get(node.id) ?? 0)
        const lift = (p.height + (isSel ? 0.022 : isHov ? 0.014 : exc * 0.012)) * tilt
        const bPt = tBoard(p.board)
        const bp = projectBoard3D(bPt.x, bPt.y, deckZ, macroCam, parX, parY, W, H)
        const tp = projectBoard3D(bPt.x, bPt.y, deckZ + lift, macroCam, parX, parY, W, H)
        baseProj.set(node.id, bp)
        topProj.set(node.id, tp)
        nextHitNodes.set(node.id, {
          x: tp.x,
          y: tp.y,
          r: Math.max(p.radius * Math.max(0.7, Math.min(1.4, tp.scale)) + 5, 11),
          depth: tp.depth,
        })
      }
      hitNodesRef.current = nextHitNodes

      // 1g. Clean Intra-Sector Structural Hairlines (City -> Property -> Unit, Person -> Team, Rule -> Workflow)
      for (const edge of architecture.structuralEdges) {
        const pa = architecture.placed.get(edge.from)
        const pb = architecture.placed.get(edge.to)
        if (!pa || !pb) continue
        const na = nodeById.get(edge.from)
        const nb = nodeById.get(edge.to)
        if (!na || !nb) continue
        const active = isNodeHighlighted(na) && isNodeHighlighted(nb)
        const deckZ = (sectorDeckZ.get(pa.group) ?? DECK_Z_REST * tilt) + 0.002
        const aPt = tBoard(pa.board)
        const bPt = tBoard(pb.board)
        const poly = projectPoly3D([aPt, bPt], macroCam, parX, parY, W, H, deckZ)
        sctx.strokeStyle = active
          ? hasFocusFilter
            ? 'rgba(221, 242, 153, 0.46)'
            : 'rgba(208, 220, 232, 0.24)'
          : 'rgba(255, 255, 255, 0.04)'
        sctx.lineWidth = (active && hasFocusFilter ? 1.15 : 0.75) * Math.max(0.7, Math.min(1.3, poly.endScale))
        strokePoly(sctx, poly)
      }

      // 1h. 3D Elevated Parabolic Crimson Conflict Arcs (disagrees_with / newer_than)
      for (const edge of architecture.conflictEdges) {
        const pa = architecture.placed.get(edge.from)
        const pb = architecture.placed.get(edge.to)
        if (!pa || !pb) continue
        const na = nodeById.get(edge.from)
        const nb = nodeById.get(edge.to)
        if (!na || !nb) continue
        const active = isNodeHighlighted(na) || isNodeHighlighted(nb)
        const aPt = tBoard(pa.board)
        const bPt = tBoard(pb.board)
        const dist = Math.hypot(bPt.x - aPt.x, bPt.y - aPt.y)
        const zA = (sectorDeckZ.get(pa.group) ?? DECK_Z_REST * tilt) + pa.height * tilt
        const zB = (sectorDeckZ.get(pb.group) ?? DECK_Z_REST * tilt) + pb.height * tilt
        const zPeak = (Math.max(zA, zB) + Math.min(0.24, 0.06 + dist * 0.14)) * tilt
        const arc = projectArc3D(aPt, bPt, zA, zPeak, zB, macroCam, parX, parY, W, H, 16)
        const alpha = active ? 0.82 : 0.18
        const sc = Math.max(0.7, Math.min(1.35, arc.endScale))

        if (active) {
          sctx.strokeStyle = `rgba(${DANGER_PAL.rgb}, ${(alpha * 0.26).toFixed(3)})`
          sctx.lineWidth = 3.6 * sc
          strokePoly(sctx, arc)
        }
        sctx.save()
        sctx.setLineDash([4, 4])
        if (!reducedMotion) sctx.lineDashOffset = -tSec * 18
        sctx.strokeStyle = `rgba(${DANGER_PAL.rgb}, ${alpha.toFixed(3)})`
        sctx.lineWidth = 1.15 * sc
        strokePoly(sctx, arc)
        sctx.restore()

        if (!reducedMotion && streamingRef.current && active) {
          const head = (tSec * 0.34 + (edge.from.charCodeAt(0) % 7) * 0.13) % 1.2
          drawThinLaserWave(sctx, arc, head - 0.24, head, DANGER_PAL, 0.9, 0.4)
        }
      }

      // 1i. On-Demand Luminous 3D Parabolic Fiber-Optic Arcs for Hover / Selection / AI Query!
      //     (ZERO spaghetti clutter at rest; razor-sharp cross-sector beams when exploring!)
      const activeArcs: { edge: BrainEdge; poly: ProjectedPoly3D; inferred: boolean }[] = []
      if (curHover || curSelected || curLit) {
        const MAX_ACTIVE_ARCS = 72
        for (const edge of brain.edges) {
          if (activeArcs.length >= MAX_ACTIVE_ARCS) break
          if (isInferred(edge.rel)) continue // already drawn above
          const touchesDirect =
            (curHover !== null && (edge.from === curHover || edge.to === curHover)) ||
            (curSelected !== null && (edge.from === curSelected || edge.to === curSelected))
          const insideLit = !curHover && curLit !== null && curLit.has(edge.from) && curLit.has(edge.to)
          if (!touchesDirect && !insideLit) continue

          const pa = architecture.placed.get(edge.from)
          const pb = architecture.placed.get(edge.to)
          if (!pa || !pb) continue
          const aPt = tBoard(pa.board)
          const bPt = tBoard(pb.board)
          const dist = Math.hypot(bPt.x - aPt.x, bPt.y - aPt.y)
          const zA = (sectorDeckZ.get(pa.group) ?? DECK_Z_REST * tilt) + pa.height * tilt
          const zB = (sectorDeckZ.get(pb.group) ?? DECK_Z_REST * tilt) + pb.height * tilt
          const arch = Math.min(0.28, 0.045 + dist * 0.16)
          const zPeak = Math.max(zA, zB) + arch * tilt
          const poly = projectArc3D(aPt, bPt, zA, zPeak, zB, macroCam, parX, parY, W, H, 16)
          activeArcs.push({ edge, poly, inferred: false })
        }

        for (let i = 0; i < activeArcs.length; i++) {
          const { edge, poly } = activeArcs[i]
          const isDirect = edge.from === curHover || edge.to === curHover || edge.from === curSelected || edge.to === curSelected
          const sc = Math.max(0.7, Math.min(1.4, poly.endScale))

          sctx.strokeStyle = `rgba(${HELIOS_LIME.rgb}, ${(isDirect ? 0.24 : 0.12).toFixed(3)})`
          sctx.lineWidth = (isDirect ? 3.2 : 2.0) * sc
          strokePoly(sctx, poly)

          sctx.strokeStyle = `rgba(${HELIOS_LIME.rgb}, ${(isDirect ? 0.64 : 0.34).toFixed(3)})`
          sctx.lineWidth = (isDirect ? 1.15 : 0.8) * sc
          strokePoly(sctx, poly)

          if (!reducedMotion && streamingRef.current && (isDirect || i % 2 === 0)) {
            const head = (animT * 0.42 + (i * 0.19) % 1) % 1.24
            drawThinLaserWave(sctx, poly, head - 0.28, head, HELIOS_LIME, isDirect ? 0.96 : 0.72, isDirect ? 0.7 : 0.25)
          }
        }

        // Direct luminous 3D neural beam linking the selected/focused node straight into the Central Helios AI Core!
        const beamSourceId = curHover ?? curSelected
        if (beamSourceId) {
          const p = architecture.placed.get(beamSourceId)
          if (p) {
            const aPt = tBoard(p.board)
            const zA = (sectorDeckZ.get(p.group) ?? DECK_Z_REST * tilt) + (p.height + 0.015) * tilt
            const dist = Math.hypot(coreBoard.x - aPt.x, coreBoard.y - aPt.y)
            const coreArc = projectArc3D(aPt, coreBoard, zA, Math.max(zA, 0.09) + Math.min(0.24, 0.07 + dist * 0.15) * tilt, 0.068 * tilt, macroCam, parX, parY, W, H, 18)
            sctx.strokeStyle = 'rgba(221, 242, 153, 0.28)'
            sctx.lineWidth = 4.2
            strokePoly(sctx, coreArc)
            sctx.strokeStyle = 'rgba(255, 255, 244, 0.78)'
            sctx.lineWidth = 1.25
            strokePoly(sctx, coreArc)
            if (!reducedMotion) {
              const head = (tSec * 0.62) % 1.18
              drawThinLaserWave(sctx, coreArc, head - 0.32, head, HELIOS_LIME, 1, 1)
            }
          }
        }
      }

      // 1j. Depth-Sorted 3D Volumetric Nodes (Sculpted Spheres, Gyro Rings & Extruded Prisms!)
      const orderedNodes = brain.nodes
        .map((node, idx) => ({
          node,
          idx,
          placed: architecture.placed.get(node.id),
          bp: baseProj.get(node.id),
          tp: topProj.get(node.id),
        }))
        .filter((x): x is { node: BrainNode; idx: number; placed: PlacedNode; bp: Projected3D; tp: Projected3D } => Boolean(x.placed && x.bp && x.tp))
        .sort((a, b) => b.tp.depth - a.tp.depth)

      for (const { node, idx, placed: p, bp, tp } of orderedNodes) {
        const pal = GROUP_PAL[p.group]
        const litNode = isNodeHighlighted(node)
        const isSel = node.id === curSelected
        const isHov = node.id === curHover
        const isFlag = curFlagged.has(node.id)
        const exc = reducedMotion ? 0 : (field.excitation.get(node.id) ?? 0)
        const activeEnergy = isSel ? 1 : isHov ? 0.92 : Math.max(exc, curLit && litNode ? 0.55 : 0)
        const deckZ = sectorDeckZ.get(p.group) ?? DECK_Z_REST * tilt
        const bPt = tBoard(p.board)
        const sc = Math.max(0.62, Math.min(1.5, tp.scale))

        sctx.save()
        if (!litNode && !isSel && !isHov) sctx.globalAlpha = 0.16

        // Pulsing crimson 3D warning ring on deck for flagged conflicts / broken gear
        if (isFlag && litNode && !reducedMotion) {
          const pu = 0.5 + 0.5 * Math.sin(tSec * 3.4 + idx * 0.9)
          drawTerminalRing(sctx, bPt.x, bPt.y, deckZ + 0.002, (0.016 + pu * 0.024) * cCur.zoom, macroCam, parX, parY, W, H, `rgba(${DANGER_PAL.rgb}, ${(0.64 - pu * 0.36).toFixed(3)})`, 1.05, false, false)
        } else if (isSel && !reducedMotion) {
          const pu = (tSec * 0.65) % 1
          drawTerminalRing(sctx, bPt.x, bPt.y, deckZ + 0.002, (0.018 + pu * 0.044) * cCur.zoom, macroCam, parX, parY, W, H, `rgba(${HELIOS_LIME.rgb}, ${((1 - pu) * 0.72).toFixed(3)})`, 1.15, false, false)
        }

        const topZ = deckZ + (p.height + (isSel ? 0.022 : isHov ? 0.014 : exc * 0.012)) * tilt

        if (node.class === 'city' || node.class === 'property') {
          // Sculpted 3D obsidian mini-Helios landmark spheres on chamfered vertical stems
          drawTerminalRing(sctx, bPt.x, bPt.y, deckZ + 0.001, (node.class === 'city' ? 0.024 : 0.017) * cCur.zoom, macroCam, parX, parY, W, H, `rgba(${activeEnergy > 0.3 ? HELIOS_LIME.rgb : pal.rgb}, 0.65)`, 1.0, true, isSel || node.class === 'city')
          if (Math.hypot(tp.x - bp.x, tp.y - bp.y) > 2) {
            const sg = sctx.createLinearGradient(bp.x, bp.y, tp.x, tp.y)
            sg.addColorStop(0, `rgba(${activeEnergy > 0.3 ? HELIOS_LIME.rgb : SILVER_MIST.rgb}, 0.52)`)
            sg.addColorStop(1, 'rgba(255, 255, 255, 0.16)')
            sctx.strokeStyle = sg
            sctx.lineWidth = 1.0 * sc
            sctx.beginPath()
            sctx.moveTo(bp.x, bp.y)
            sctx.lineTo(tp.x, tp.y)
            sctx.stroke()
          }
          const r = (node.class === 'city' ? 9.6 : 7.4) * sc * (isSel || isHov ? 1.18 : 1)
          const rim = isFlag ? DANGER_PAL : activeEnergy > 0.3 ? HELIOS_LIME : pal
          drawHeliosMiniSphere(sctx, tp.x, tp.y, r, rim, activeEnergy, tSec, idx * 0.7)
          if (isSel || isHov) {
            drawPinpointStar(sctx, tp.x, tp.y, HELIOS_LIME, 18 * sc, 2.0 * sc, 10 * sc, 0.94)
            drawAnamorphic(sctx, tp.x, tp.y, 54 * sc, HELIOS_LIME.rgb, 0.26)
          }
        } else if (node.class === 'topic') {
          // Sculpted 3D optical gyro-ring hub for operational Topics
          const ringR = 0.022 * cCur.zoom * (isSel || isHov ? 1.2 : 1)
          drawTerminalRing(sctx, bPt.x, bPt.y, deckZ + 0.002, ringR, macroCam, parX, parY, W, H, `rgba(${activeEnergy > 0.3 ? HELIOS_LIME.rgb : pal.rgb}, 0.32)`, 0.9, true, false)
          drawTerminalRing(sctx, bPt.x, bPt.y, topZ, ringR * 0.95, macroCam, parX, parY, W, H, `rgba(${activeEnergy > 0.3 ? HELIOS_LIME.rgb : pal.rgb}, ${(0.72 + activeEnergy * 0.26).toFixed(3)})`, 1.45, true, isSel || isHov)
          drawPinpointStar(sctx, tp.x, tp.y, activeEnergy > 0.3 ? HELIOS_LIME : pal, (10 + activeEnergy * 8) * sc, (1.4 + activeEnergy * 0.7) * sc, activeEnergy > 0.3 ? 8 * sc : 0, 0.72 + activeEnergy * 0.26)
        } else {
          // True Blender-style 3D extruded beveled obsidian prism / data monolith!
          const halfSize = (p.radius / 720) * cCur.zoom * (isSel || isHov ? 1.28 : 1)
          drawExtrudedPrism3D(
            sctx,
            bPt.x,
            bPt.y,
            Math.max(0.0065 * cCur.zoom, halfSize),
            deckZ,
            topZ,
            macroCam,
            parX,
            parY,
            W,
            H,
            pal,
            activeEnergy,
            isFlag,
            Boolean(node.staffOnly),
          )
          if (isFlag && litNode) {
            drawPinpointStar(sctx, tp.x, tp.y, DANGER_PAL, 15 * sc, 1.8 * sc, 8 * sc, 0.95)
          } else if (isSel || isHov || exc > 0.35) {
            drawPinpointStar(sctx, tp.x, tp.y, HELIOS_LIME, (isSel ? 18 : 13) * sc, (isSel ? 2.0 : 1.5) * sc, (isSel ? 10 : 6) * sc, Math.max(activeEnergy, 0.85))
            if (isSel || isHov) drawAnamorphic(sctx, tp.x, tp.y, 44 * sc, HELIOS_LIME.rgb, 0.24)
          }
        }

        sctx.restore()
      }

      // ---- PASS 2 & 3: OPTICAL TILT-SHIFT DOF BOKEH + ADDITIVE BLOOM --------
      const dofStrength = tilt * Math.max(0, 1 - (cCur.zoom - 1) * 0.55)
      if (dofStrength > 0.14) {
        bctx.clearRect(0, 0, bw, bh)
        bctx.filter = `blur(${(3.4 * dofStrength).toFixed(1)}px)`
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
      if (dofStrength > 0.14) mainCtx.drawImage(mBlurC, 0, 0, W, H)
      mainCtx.save()
      mainCtx.globalCompositeOperation = 'lighter'
      mainCtx.globalAlpha = 0.4
      mainCtx.drawImage(bloomC, 0, 0, W, H)
      mainCtx.restore()

      // ---- PASS 4: PRIORITY-FILTERED FROSTED OBSIDIAN LABELS ----------------
      const candidates: (LabelCandidate & { node: BrainNode; text: string; prominent: boolean })[] = []
      for (const node of brain.nodes) {
        const sp = topProj.get(node.id)
        if (!sp) continue
        if (sp.x < -60 || sp.x > W + 60 || sp.y < -24 || sp.y > H + 24) continue

        const isSel = node.id === curSelected
        const isHov = node.id === curHover
        const isNearHov = hoverNeighbors.has(node.id)
        const inGroup = curGroup !== null && groupOf(node.class) === curGroup
        const isMajor = node.class === 'city' || node.class === 'property' || (node.class === 'topic' && (inGroup || cCur.zoom >= 1.25)) || (node.class === 'team' && (inGroup || cCur.zoom >= 1.3))
        const shouldShow =
          isSel ||
          isHov ||
          isNearHov ||
          (curLit !== null && curLit.size <= 16 && curLit.has(node.id)) ||
          (isNodeHighlighted(node) && (isMajor || (inGroup && cCur.zoom >= 1.45) || cCur.zoom >= 2.15))

        if (!shouldShow) continue

        const clipped = node.label.length > 26 ? `${node.label.slice(0, 25)}…` : node.label
        const prominent = isSel || isHov || node.class === 'city' || node.class === 'property'
        const fontSize = prominent ? 11 : 10
        mainCtx.font = `${prominent ? 600 : 500} ${fontSize}px Inter, system-ui, sans-serif`
        const textW = mainCtx.measureText(clipped).width
        const pillW = textW + (prominent ? 16 : 10)
        const pillH = fontSize + 7

        candidates.push({
          id: node.id,
          node,
          text: clipped,
          prominent,
          x: sp.x,
          y: sp.y - 13 * Math.max(0.75, Math.min(1.25, sp.scale)) - pillH * 0.5,
          width: pillW,
          height: pillH,
          priority: priorityOf(node, curSelected, curHover, hoverNeighbors, curFlagged, curGroup),
          pinned: isSel || isHov,
        })
      }

      const visibleLabels = selectVisibleLabels(candidates, 6)
      mainCtx.textAlign = 'center'
      mainCtx.textBaseline = 'middle'

      for (const item of visibleLabels) {
        const isSel = item.id === curSelected
        const isHov = item.id === curHover
        const fontSize = item.prominent ? 11 : 10
        mainCtx.font = `${item.prominent ? 600 : 500} ${fontSize}px Inter, system-ui, sans-serif`

        if (item.prominent) {
          drawRoundedPill(mainCtx, item.x - item.width / 2, item.y - item.height / 2, item.width, item.height, 999)
          mainCtx.fillStyle = 'rgba(12, 13, 16, 0.88)'
          mainCtx.fill()
          mainCtx.lineWidth = isSel ? 1.2 : 0.85
          mainCtx.strokeStyle = isSel ? 'rgba(221, 242, 153, 0.82)' : isHov ? 'rgba(221, 242, 153, 0.5)' : 'rgba(255, 255, 255, 0.14)'
          mainCtx.stroke()
          mainCtx.fillStyle = isSel ? '#f7ffe5' : '#f2f4f7'
          mainCtx.fillText(item.text, item.x, item.y + 0.5)
        } else {
          mainCtx.lineWidth = 3.2
          mainCtx.lineJoin = 'round'
          mainCtx.strokeStyle = 'rgba(8, 9, 12, 0.94)'
          mainCtx.strokeText(item.text, item.x, item.y)
          mainCtx.fillStyle = 'rgba(218, 224, 232, 0.88)'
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
  }, [brain.nodes, brain.edges, architecture, nodeById])

  // ---- Hit testing (nodes first, then extruded 3D sector slabs) ------------
  function pointInQuad(px: number, py: number, q: [Projected3D, Projected3D, Projected3D, Projected3D]): boolean {
    let inside = false
    for (let i = 0, j = 3; i < 4; j = i++) {
      const xi = q[i].x
      const yi = q[i].y
      const xj = q[j].x
      const yj = q[j].y
      const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-6) + xi
      if (intersect) inside = !inside
    }
    return inside
  }

  function hitTestNode(clientX: number, clientY: number): BrainNode | null {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    const mx = clientX - rect.left
    const my = clientY - rect.top
    let best: BrainNode | null = null
    let bestScore = Infinity
    for (const node of brain.nodes) {
      const h = hitNodesRef.current.get(node.id)
      if (!h) continue
      const d = Math.hypot(mx - h.x, my - h.y)
      if (d <= h.r && d < bestScore) {
        best = node
        bestScore = d
      }
    }
    return best
  }

  function hitTestSector(clientX: number, clientY: number): GroupId | null {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    const mx = clientX - rect.left
    const my = clientY - rect.top
    for (const [gid, quad] of hitSectorsRef.current) {
      if (pointInQuad(mx, my, quad)) return gid
    }
    return null
  }

  function onPointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    event.currentTarget.setPointerCapture?.(event.pointerId)
    const isPan = event.shiftKey || event.button === 2 || !is3D
    dragRef.current = { x: event.clientX, y: event.clientY, moved: false, mode: isPan ? 'pan' : 'orbit' }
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
      dragRef.current = { ...from, x: event.clientX, y: event.clientY, moved: true }
      if (!dragging) setDragging(true)

      if (from.mode === 'orbit') {
        targetCamRef.current = {
          ...targetCamRef.current,
          yaw: Math.max(-1.25, Math.min(1.25, targetCamRef.current.yaw + dx * 0.0055)),
          pitch: Math.max(0.18, Math.min(1.04, targetCamRef.current.pitch + dy * 0.0045)),
        }
      } else {
        const { w, h } = sizeRef.current
        const scale = 1.6 / (Math.min(w, h) * targetCamRef.current.zoom)
        targetCamRef.current = {
          ...targetCamRef.current,
          panX: Math.max(-1.3, Math.min(1.3, targetCamRef.current.panX + dx * scale)),
          panY: Math.max(-1.0, Math.min(1.0, targetCamRef.current.panY + dy * scale)),
        }
      }
      return
    }

    const hitNode = hitTestNode(event.clientX, event.clientY)
    const nextHover = hitNode?.id ?? null
    if (nextHover !== hoverIdRef.current) {
      setHoverId(nextHover)
      if (nextHover) {
        triggerBurst(fieldRef.current, nextHover, { lit: litRef.current, kind: 'thought', energy: 0.85, hops: 1, maxFanout: 8 })
      }
    }

    const hitSec = hitNode ? groupOf(hitNode.class) : hitTestSector(event.clientX, event.clientY)
    if (hitSec !== hoverGroupRef.current) setHoverGroup(hitSec)
  }

  function onPointerUp(event: ReactPointerEvent<HTMLCanvasElement>) {
    const wasDrag = dragRef.current?.moved
    dragRef.current = null
    if (dragging) setDragging(false)
    if (wasDrag) return

    const hitNode = hitTestNode(event.clientX, event.clientY)
    if (hitNode) {
      triggerBurst(fieldRef.current, hitNode.id, { lit: litRef.current, kind: 'focus', energy: 1, hops: 3, maxFanout: 16 })
      onSelectNode(hitNode.id)
      return
    }
    const hitSec = hitTestSector(event.clientX, event.clientY)
    if (hitSec) {
      onSelectGroup(activeGroup === hitSec ? null : hitSec)
      return
    }
    onSelectNode(null)
    onSelectGroup(null)
  }

  const hoveredNode = hoverId ? (nodeById.get(hoverId) ?? null) : null
  const hoveredLinks = hoverId ? (architecture.degree.get(hoverId) ?? 0) : 0
  const hoveredGroup = hoveredNode ? groupOf(hoveredNode.class) : null

  return (
    <div
      ref={wrapRef}
      className="brn-canvas-wrap"
      data-dragging={dragging || undefined}
      data-hovering={Boolean(hoveredNode || hoverGroup) || undefined}
    >
      <canvas
        ref={canvasRef}
        className="brn-canvas"
        role="img"
        aria-label={`3D Knowledge Brain: ${brain.nodes.length} entries grouped across 6 architectural sectors and ${brain.edges.length} links.`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onDoubleClick={resetCamera}
        onContextMenu={(e) => e.preventDefault()}
        onPointerLeave={() => {
          dragRef.current = null
          ptrRef.current.active = false
          setDragging(false)
          setHoverId(null)
          setHoverGroup(null)
        }}
      />

      {/* Central Interactive WebGL2 Helios AI Core Orb (exact same signature as Agents overview) */}
      <div
        ref={coreOrbRef}
        className={`brn-core-nexus${askOpen ? ' is-active' : ''}${orbState === 'think' ? ' is-thinking' : ''}`}
      >
        <div className="brn-core-aura" aria-hidden="true" />
        <OrbButton
          className="brn-core-orb-btn"
          label="Ask the AI Brain"
          pressed={askOpen}
          state={!streaming ? 'idle' : orbState}
          size={78}
          theme="dark"
          onClick={onOpenAsk}
        />
        <span className="brn-core-whisper" aria-hidden="true">
          Ask the AI Brain
        </span>
      </div>

      {/* 6 Floating Glass Sector Deck Headers synced in 3D parallax */}
      {architecture.sectors.map((sector) => {
        const isSel = activeGroup === sector.id
        const isHov = hoverGroup === sector.id
        const isDim = activeGroup !== null && !isSel && !lit
        return (
          <Button
            key={sector.id}
            variant="ghost"
            size="sm"
            ref={(el: HTMLButtonElement | null) => {
              sectorCardRefs.current[sector.id] = el
            }}
            className="brn-sector-tag"
            data-group={sector.id}
            data-selected={isSel || undefined}
            data-hover={isHov || undefined}
            data-dim={isDim || undefined}
            onPointerEnter={() => setHoverGroup(sector.id)}
            onPointerLeave={() => setHoverGroup(null)}
            onClick={() => onSelectGroup(isSel ? null : sector.id)}
          >
            <span className="brn-grp-ico" aria-hidden="true">
              <Icon name={GROUP_ICON[sector.id]} size={13} />
            </span>
            <span className="brn-sector-name">{sector.label}</span>
            <Mono size="sm" className="brn-sector-count">
              {sector.total}
            </Mono>
            {sector.alertCount > 0 && (
              <span className="brn-sector-alert" title={`${sector.alertCount} needing checking`}>
                {sector.alertCount}
              </span>
            )}
          </Button>
        )
      })}

      {/* Bottom-Left Live Status & Hover Preview */}
      <div className="brn-hud-bl">
        {hoveredNode && hoveredGroup ? (
          <div className="brn-hover-card" aria-hidden="true">
            <div className="adm-row-8">
              <span className="brn-grp-ico is-accent" aria-hidden="true">
                <Icon name={GROUP_ICON[hoveredGroup]} size={13} />
              </span>
              <Mono size="sm" className="muted">
                {CLASSES[hoveredNode.class].label} · {hoveredLinks} {hoveredLinks === 1 ? 'link' : 'links'}
              </Mono>
              {hoveredNode.staffOnly && (
                <Mono size="sm" className="muted">
                  · Staff only
                </Mono>
              )}
              {flagged.has(hoveredNode.id) && (
                <Mono size="sm" className="adm-danger">
                  · Check
                </Mono>
              )}
            </div>
            <Text size="sm" style={{ fontWeight: 500 }}>
              {hoveredNode.label}
            </Text>
            {hoveredNode.text && (
              <Text size="xs" tone="sec" className="adm-clamp-2">
                {hoveredNode.text}
              </Text>
            )}
          </div>
        ) : (
          <div className="brn-status-strip">
            <div className="brn-live-pill" data-active={streaming || undefined}>
              <Orb state={streaming ? 'think' : 'idle'} size={16} theme="dark" />
              <Mono size="sm">{streaming ? 'Live synapses' : 'Synapses paused'}</Mono>
            </div>
            {ticker && streaming && (
              <div className="brn-ticker" data-kind={ticker.kind} aria-hidden="true">
                <Mono size="sm">
                  {ticker.from} · {ticker.rel} → {ticker.to}
                </Mono>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom-Right Compact 3D Camera & Flow Controls (shifts gently when right drawer opens) */}
      <div className={drawerOpen ? 'brn-hud-br is-shifted' : 'brn-hud-br'}>
        <Mono size="sm" className="brn-orbit-hint" aria-hidden="true">
          Drag to orbit · Scroll to zoom
        </Mono>
        <div className="brn-cam-pill">
          <Button size="sm" variant="ghost" onClick={fireWave}>
            Pulse
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setStreaming((on) => !on)}>
            {streaming ? 'Pause' : 'Resume'}
          </Button>
          <span className="brn-cam-sep" aria-hidden="true" />
          <Button size="sm" variant="ghost" onClick={() => setIs3D((v) => !v)} label={is3D ? 'Switch to flat 2D view' : 'Switch to 3D macro view'}>
            {is3D ? '3D' : '2D'}
          </Button>
          <Button size="sm" variant="ghost" label="Zoom in" onClick={() => zoomBy(1.26)}>
            +
          </Button>
          <Button size="sm" variant="ghost" label="Zoom out" onClick={() => zoomBy(1 / 1.26)}>
            −
          </Button>
          <Button size="sm" variant="ghost" onClick={resetCamera}>
            Reset
          </Button>
        </div>
      </div>
    </div>
  )
}
