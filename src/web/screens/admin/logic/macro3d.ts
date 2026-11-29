// Pure 3D Obsidian Macro perspective camera & elevation math shared by the
// Playbook Brain and Ontology 3D circuit stages, matching the optical language
// of AgentCircuitCanvas (pitch, yaw, roll, cursor parallax, depth sorting and
// smooth 3D <-> 2D tilt transitions). No React, no Canvas API.
import type { ClassId } from '../../../../domain/playbook'
import type { BoardPoint } from './agentCircuit'

export type MacroCamera = {
  /** Forward tilt in radians (0 = flat top-down 2D, ~0.68..0.9 = macro 3D). */
  pitch: number
  /** Rotation around board normal in radians. */
  yaw: number
  /** Subtle cinematic lens roll in radians. */
  roll: number
  /** Camera distance from board origin. */
  camDist: number
  /** Focal length multiplier. */
  fov: number
  /** Normalized screen anchor X (0..1). */
  centerX: number
  /** Normalized screen anchor Y (0..1). */
  centerY: number
}

export type Projected3D = {
  x: number
  y: number
  /** Perspective scale relative to board origin (>1 closer to lens, <1 farther). */
  scale: number
  /** Camera-space depth (larger = farther from viewer, used for painter sorting). */
  depth: number
}

export type ProjectedPoly3D = {
  pts: BoardPoint[]
  scales: number[]
  cum: number[]
  totalLength: number
  end: BoardPoint
  endScale: number
}

export const BRAIN_CAM_3D: MacroCamera = {
  pitch: 0.64,
  yaw: -0.18,
  roll: 0.022,
  camDist: 2.28,
  fov: 1.38,
  centerX: 0.5,
  centerY: 0.52,
}

export const BRAIN_CAM_2D: MacroCamera = {
  pitch: 0,
  yaw: 0,
  roll: 0,
  camDist: 2.28,
  fov: 1.24,
  centerX: 0.5,
  centerY: 0.5,
}

export const ONTO_CAM_3D: MacroCamera = {
  pitch: 0.68,
  yaw: -0.1,
  roll: 0.014,
  camDist: 2.26,
  fov: 1.32,
  centerX: 0.5,
  centerY: 0.5,
}

/** Hero Blender-style 3D macro angle for the architectural 6-sector Brain diorama. */
export const BRAIN_ARCH_CAM_3D: MacroCamera = {
  pitch: 0.72,
  yaw: -0.18,
  roll: 0.014,
  camDist: 2.48,
  fov: 1.24,
  centerX: 0.49,
  centerY: 0.52,
}

export const BRAIN_ARCH_CAM_2D: MacroCamera = {
  pitch: 0,
  yaw: 0,
  roll: 0,
  camDist: 2.48,
  fov: 1.06,
  centerX: 0.49,
  centerY: 0.51,
}

/**
 * Projects a 3D parabolic fiber-optic arc between two elevated points `(a, zA)`
 * and `(b, zB)` arching smoothly through 3D space up to `zPeak`.
 */
export function projectArc3D(
  a: BoardPoint,
  b: BoardPoint,
  zA: number,
  zPeak: number,
  zB: number,
  cam: MacroCamera,
  parX: number,
  parY: number,
  W: number,
  H: number,
  steps = 16,
): ProjectedPoly3D {
  const pts: BoardPoint[] = []
  const scales: number[] = []
  const cum: number[] = [0]
  let total = 0
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const bx = a.x + (b.x - a.x) * t
    const by = a.y + (b.y - a.y) * t
    // Smooth quadratic elevation arch rising above the 3D decks
    const bz = (1 - t) * (1 - t) * zA + 2 * (1 - t) * t * zPeak + t * t * zB
    const pr = projectBoard3D(bx, by, bz, cam, parX, parY, W, H)
    pts.push({ x: pr.x, y: pr.y })
    scales.push(pr.scale)
    if (i > 0) {
      total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
      cum.push(total)
    }
  }
  return {
    pts,
    scales,
    cum,
    totalLength: Math.max(1, total),
    end: pts[pts.length - 1] ?? { x: 0, y: 0 },
    endScale: scales[scales.length - 1] ?? 1,
  }
}

/** Projects the 4 corners of a horizontal rectangle at height `bz` into 3D perspective. */
export function projectRect3D(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  bz: number,
  cam: MacroCamera,
  parX: number,
  parY: number,
  W: number,
  H: number,
): [Projected3D, Projected3D, Projected3D, Projected3D] {
  return [
    projectBoard3D(x0, y0, bz, cam, parX, parY, W, H),
    projectBoard3D(x1, y0, bz, cam, parX, parY, W, H),
    projectBoard3D(x1, y1, bz, cam, parX, parY, W, H),
    projectBoard3D(x0, y1, bz, cam, parX, parY, W, H),
  ]
}

/** Linearly interpolates between two macro camera presets (e.g. smooth 3D <-> 2D tilt). */
export function blendMacroCamera(flat: MacroCamera, tilted: MacroCamera, tilt: number): MacroCamera {
  const t = Math.max(0, Math.min(1, tilt))
  const lerp = (a: number, b: number) => a + (b - a) * t
  return {
    pitch: lerp(flat.pitch, tilted.pitch),
    yaw: lerp(flat.yaw, tilted.yaw),
    roll: lerp(flat.roll, tilted.roll),
    camDist: lerp(flat.camDist, tilted.camDist),
    fov: lerp(flat.fov, tilted.fov),
    centerX: lerp(flat.centerX, tilted.centerX),
    centerY: lerp(flat.centerY, tilted.centerY),
  }
}

/**
 * Projects a 3D board point `(bx, by, bz)` (where `bz > 0` rises vertically
 * above the obsidian PCB slab) into screen pixels with smooth cursor parallax.
 */
export function projectBoard3D(
  bx: number,
  by: number,
  bz: number,
  cam: MacroCamera,
  parX: number,
  parY: number,
  W: number,
  H: number,
): Projected3D {
  const yaw = cam.yaw + parX * 0.032
  const pitch = cam.pitch + parY * 0.024
  const cy = Math.cos(yaw)
  const sy = Math.sin(yaw)
  const rx = bx * cy - by * sy
  const ry = bx * sy + by * cy

  const cp = Math.cos(pitch)
  const sp = Math.sin(pitch)
  // Positive `bz` rises upward off the board surface toward the camera/top of frame.
  const ty = ry * cp - bz * sp
  const tz = ry * sp + bz * cp

  const cr = Math.cos(cam.roll)
  const sr = Math.sin(cam.roll)
  const fx = rx * cr - ty * sr
  const fy = rx * sr + ty * cr

  const zCam = Math.max(0.45, cam.camDist - tz)
  const unit = Math.min(W, H) * cam.fov
  const sc = unit / zCam
  return {
    x: W * cam.centerX + fx * sc,
    y: H * cam.centerY + fy * sc,
    scale: sc / (unit / cam.camDist),
    depth: zCam,
  }
}

/** Projects a 2D polyline resting on the obsidian board (`bz = 0`) into 3D perspective. */
export function projectPoly3D(
  boardPts: readonly BoardPoint[],
  cam: MacroCamera,
  parX: number,
  parY: number,
  W: number,
  H: number,
  bz = 0,
): ProjectedPoly3D {
  const pts: BoardPoint[] = []
  const scales: number[] = []
  const cum: number[] = [0]
  let total = 0
  for (let i = 0; i < boardPts.length; i++) {
    const pr = projectBoard3D(boardPts[i].x, boardPts[i].y, bz, cam, parX, parY, W, H)
    pts.push({ x: pr.x, y: pr.y })
    scales.push(pr.scale)
    if (i > 0) {
      total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
      cum.push(total)
    }
  }
  return {
    pts,
    scales,
    cum,
    totalLength: Math.max(1, total),
    end: pts[pts.length - 1] ?? { x: 0, y: 0 },
    endScale: scales[scales.length - 1] ?? 1,
  }
}

/** Samples a projected 3D polyline at normalized arc-length `u` (0..1). */
export function samplePoly3D(poly: ProjectedPoly3D, u: number): BoardPoint {
  const target = Math.max(0, Math.min(1, u)) * poly.totalLength
  const { cum, pts } = poly
  if (pts.length === 0) return { x: 0, y: 0 }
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

/**
 * Physical elevation above the obsidian PCB slab by ontology hierarchy:
 * cities and properties hover highest like optical beacons, while place facts
 * and notes nestle close to the silicon traces.
 */
const CLASS_Z: Partial<Record<ClassId, number>> = {
  city: 0.068,
  property: 0.052,
  topic: 0.044,
  unit: 0.036,
  building: 0.032,
  rule: 0.028,
  workflow: 0.028,
  team: 0.026,
}

export function elevationOf(cls: ClassId, active = false): number {
  const base = CLASS_Z[cls] ?? 0.014
  return active ? base + 0.022 : base
}
