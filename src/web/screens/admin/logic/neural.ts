// Pure logic for the living Helios Bio-Motherboard Knowledge Graph:
// organic filleted 45-degree PCB traces, curved dendritic filaments,
// reactive ASCII-Matrix glyph mapping, multi-hop synaptic pulse simulation,
// smooth camera flight and screen-space label collision avoidance.
// No React, no Canvas API.
import { isInferred, type BrainEdge, type BrainNode, type RelationId } from '../../../../domain/playbook'
import { isLandmark, type Point } from './brain'

export type EdgeCurve = {
  cx: number
  cy: number
  len: number
}

/**
 * Sampled organic trace path (either a filleted 45-degree PCB bus trace or a
 * smooth dendritic curve) with cumulative arc lengths so impulses glide at
 * constant velocity around every bend.
 */
export type TracePath = {
  kind: 'pcb' | 'organic'
  points: Point[]
  cumLen: number[]
  totalLen: number
  /** Optional motherboard via-pad coordinate along the trace. */
  via: Point | null
}

export type PulseKind = 'thought' | 'focus' | 'conflict'

export type SynapsePulse = {
  id: number
  from: string
  to: string
  edgeKey: string
  rel: RelationId
  /** Progress along the trace (0..1). */
  t: number
  /** Remaining stagger delay in seconds before the pulse leaves `from`. */
  delay: number
  /** Progress per second. */
  speed: number
  /** Luminous intensity (0..1), attenuates across hops. */
  energy: number
  /** Remaining synaptic relays when arriving at `to`. */
  hopsLeft: number
  kind: PulseKind
  /** Nodes already traversed by this cascade so waves sweep outward instead of oscillating. */
  visited: ReadonlySet<string>
}

export type SomaRipple = {
  id: number
  nodeId: string
  /** Expansion progress (0..1). */
  t: number
  kind: PulseKind
  energy: number
}

export type SynapseLogEntry = {
  id: number
  from: string
  to: string
  rel: RelationId
  kind: PulseKind
}

export type IncidentEdge = {
  edgeKey: string
  other: string
  rel: RelationId
  inferred: boolean
  loose: boolean
}

export type NeuralField = {
  adj: Map<string, IncidentEdge[]>
  landmarks: string[]
  inferredEdges: { from: string; to: string; edgeKey: string; rel: RelationId }[]
  pulses: SynapsePulse[]
  ripples: SomaRipple[]
  /** Current glow intensity (0..1) per node id when a neuron fires or receives a signal. */
  excitation: Map<string, number>
  /** Fading phosphor afterglow (0..1) on edges a signal just traversed. */
  edgeExcitation: Map<string, number>
  /** Most recent synaptic hops for the monospace bus telemetry strip. */
  recentEvents: SynapseLogEntry[]
  nextId: number
  ambientCooldown: number
  conflictCooldown: number
}

const MAX_PULSES = 72
const MAX_RIPPLES = 36
const MAX_EVENTS = 4
const LOOSE_RELS = new Set<RelationId>(['on_topic', 'handles', 'serves'])

/** Canonical edge key matching the graph's edge identity. */
export const edgeKeyOf = (edge: Pick<BrainEdge, 'from' | 'rel' | 'to'>) => `${edge.from}|${edge.rel}|${edge.to}`

/** Simple deterministic 32-bit FNV-1a hash so geometry stays stable across renders. */
function hashString(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/**
 * Deterministic gentle quadratic Bezier control point for an organic dendritic
 * link between two nodes. Parallel or nearby edges bend smoothly apart without
 * ballooning on long cross-graph links.
 */
export function edgeCurve(a: Point, b: Point, key: string): EdgeCurve {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy)
  if (len < 0.01) return { cx: a.x, cy: a.y, len: 0 }
  const h = hashString(key)
  const sign = (h & 1) === 0 ? 1 : -1
  const frac = 0.07 + ((h >>> 1) % 100) / 1000
  const offset = sign * Math.min(len * frac, 48)
  const nx = -dy / len
  const ny = dx / len
  return {
    cx: (a.x + b.x) / 2 + nx * offset,
    cy: (a.y + b.y) / 2 + ny * offset,
    len,
  }
}

/** Point at parameter `t` (0..1) along the quadratic Bezier curve (a, c, b). */
export function pointOnCurve(a: Point, c: Point, b: Point, t: number): Point {
  const u = 1 - t
  return {
    x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
    y: u * u * a.y + 2 * u * t * c.y + t * t * b.y,
  }
}

function buildTraceFromPoints(kind: 'pcb' | 'organic', pts: Point[], via: Point | null): TracePath {
  const cumLen = [0]
  let total = 0
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
    cumLen.push(total)
  }
  return { kind, points: pts, cumLen, totalLen: total, via }
}

/** Rounds each sharp vertex of a polyline into a silky organic Bezier fillet. */
function filletPolyline(vertices: readonly Point[], radius = 14, arcSteps = 4): Point[] {
  if (vertices.length <= 2) return [...vertices]
  const out: Point[] = [vertices[0]]
  for (let i = 1; i < vertices.length - 1; i++) {
    const prev = vertices[i - 1]
    const curr = vertices[i]
    const next = vertices[i + 1]
    const d1 = Math.hypot(curr.x - prev.x, curr.y - prev.y)
    const d2 = Math.hypot(next.x - curr.x, next.y - curr.y)
    if (d1 < 1 || d2 < 1) {
      out.push(curr)
      continue
    }
    const r = Math.min(radius, d1 * 0.42, d2 * 0.42)
    const entry = { x: curr.x - ((curr.x - prev.x) / d1) * r, y: curr.y - ((curr.y - prev.y) / d1) * r }
    const exit = { x: curr.x + ((next.x - curr.x) / d2) * r, y: curr.y + ((next.y - curr.y) / d2) * r }
    out.push(entry)
    for (let s = 1; s < arcSteps; s++) {
      out.push(pointOnCurve(entry, curr, exit, s / arcSteps))
    }
    out.push(exit)
  }
  out.push(vertices[vertices.length - 1])
  return out
}

/**
 * Builds an organic filleted 45-degree motherboard PCB trace (for structural
 * links) or a smooth dendritic filament (for semantic/loose links).
 */
export function buildEdgeTrace(a: Point, b: Point, key: string, mode: 'pcb' | 'organic'): TracePath {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy)
  const adx = Math.abs(dx)
  const ady = Math.abs(dy)

  // Very short or near-axial links use a smooth organic curve so they never feel cramped.
  if (mode === 'organic' || len < 34 || Math.min(adx, ady) < 8) {
    const curve = edgeCurve(a, b, key)
    const c = { x: curve.cx, y: curve.cy }
    const steps = 10
    const pts: Point[] = []
    for (let i = 0; i <= steps; i++) pts.push(pointOnCurve(a, c, b, i / steps))
    return buildTraceFromPoints('organic', pts, null)
  }

  // Deterministic 45-degree octilinear motherboard routing:
  // straight -> 45-degree diagonal -> straight, with organic rounded fillets.
  const h = hashString(key)
  const split = 0.24 + ((h % 52) / 100) // 0.24..0.75 so parallel traces fan cleanly
  const sx = Math.sign(dx)
  const sy = Math.sign(dy)

  let p1: Point
  let p2: Point
  if (adx >= ady) {
    const straight = adx - ady
    p1 = { x: a.x + sx * straight * split, y: a.y }
    p2 = { x: p1.x + sx * ady, y: b.y }
  } else {
    const straight = ady - adx
    p1 = { x: a.x, y: a.y + sy * straight * split }
    p2 = { x: b.x, y: p1.y + sy * adx }
  }

  const filleted = filletPolyline([a, p1, p2, b], 15, 4)
  // Place a subtle via-pad right at the midpoint of the 45-degree diagonal segment.
  const via = len >= 62 ? { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 } : null
  return buildTraceFromPoints('pcb', filleted, via)
}

/**
 * Samples a point at normalized arc-length `t` (0..1) along `trace`.
 * Set `reverse = true` when a pulse travels from `b` back to `a`.
 */
export function pointOnTrace(trace: TracePath, t: number, reverse = false): Point {
  const pts = trace.points
  if (pts.length === 0) return { x: 0, y: 0 }
  if (pts.length === 1 || trace.totalLen <= 0) return pts[0]
  const clamped = Math.max(0, Math.min(1, reverse ? 1 - t : t))
  const target = clamped * trace.totalLen

  // Linear scan is ultra-fast because each trace has <= 14 points.
  for (let i = 1; i < trace.cumLen.length; i++) {
    const prevLen = trace.cumLen[i - 1]
    const nextLen = trace.cumLen[i]
    if (target <= nextLen || i === trace.cumLen.length - 1) {
      const span = Math.max(1e-6, nextLen - prevLen)
      const f = Math.max(0, Math.min(1, (target - prevLen) / span))
      const p0 = pts[i - 1]
      const p1 = pts[i]
      return { x: p0.x + (p1.x - p0.x) * f, y: p0.y + (p1.y - p0.y) * f }
    }
  }
  return pts[pts.length - 1]
}

const MATRIX_IDLE = ['·', '·', '·', '·', '·', ':', '·', '+'] as const
const MATRIX_WARM = ['·', ':', '+', '┼', '×', '░'] as const
const MATRIX_HOT = ['+', '┼', '◇', '◈', '░', '▒', '×', '·'] as const
const MATRIX_FAULT = ['×', '┼', '◇', '▒', '·'] as const

/**
 * Chooses a deterministic ASCII/Matrix glyph for a background substrate cell
 * based on its grid index, live neural excitation energy and time bucket.
 */
export function matrixGlyphFor(col: number, row: number, energy: number, timeBucket: number, fault = false): string {
  const seed = Math.imul(col * 374761393 + row * 668265263, 1274126177) >>> 0
  if (fault && energy > 0.22) {
    return MATRIX_FAULT[(seed + timeBucket) % MATRIX_FAULT.length]
  }
  if (energy > 0.58) {
    return MATRIX_HOT[(seed + timeBucket) % MATRIX_HOT.length]
  }
  if (energy > 0.22) {
    return MATRIX_WARM[(seed + (timeBucket >> 1)) % MATRIX_WARM.length]
  }
  return MATRIX_IDLE[seed % MATRIX_IDLE.length]
}

/** Builds a clean neural simulation field from the currently visible graph. */
export function createNeuralField(nodes: readonly BrainNode[], edges: readonly BrainEdge[]): NeuralField {
  const adj = new Map<string, IncidentEdge[]>()
  for (const node of nodes) adj.set(node.id, [])
  const inferredEdges: NeuralField['inferredEdges'] = []

  for (const edge of edges) {
    const fromList = adj.get(edge.from)
    const toList = adj.get(edge.to)
    if (!fromList || !toList || edge.from === edge.to) continue
    const key = edgeKeyOf(edge)
    const inferred = isInferred(edge.rel)
    const loose = LOOSE_RELS.has(edge.rel)
    fromList.push({ edgeKey: key, other: edge.to, rel: edge.rel, inferred, loose })
    toList.push({ edgeKey: key, other: edge.from, rel: edge.rel, inferred, loose })
    if (inferred) inferredEdges.push({ from: edge.from, to: edge.to, edgeKey: key, rel: edge.rel })
  }

  const landmarks = nodes.filter((n) => isLandmark(n.class) && (adj.get(n.id)?.length ?? 0) > 0).map((n) => n.id)
  if (landmarks.length === 0) {
    for (const [id, list] of adj) if (list.length > 0) landmarks.push(id)
  }

  return {
    adj,
    landmarks,
    inferredEdges,
    pulses: [],
    ripples: [],
    excitation: new Map(),
    edgeExcitation: new Map(),
    recentEvents: [],
    nextId: 1,
    ambientCooldown: 0.15,
    conflictCooldown: 0.5,
  }
}

function recordEvent(field: NeuralField, entry: Omit<SynapseLogEntry, 'id'>) {
  field.recentEvents.unshift({ id: field.nextId++, ...entry })
  if (field.recentEvents.length > MAX_EVENTS) field.recentEvents.length = MAX_EVENTS
}

function excite(field: NeuralField, nodeId: string, energy: number, kind: PulseKind, withRipple = true) {
  const prev = field.excitation.get(nodeId) ?? 0
  if (energy > prev) field.excitation.set(nodeId, Math.min(1, energy))
  if (withRipple && field.ripples.length < MAX_RIPPLES) {
    field.ripples.push({ id: field.nextId++, nodeId, t: 0, kind, energy })
  }
}

function edgeSpeed(edge: IncidentEdge, kind: PulseKind): number {
  if (kind === 'conflict') return 1.15
  if (kind === 'focus') return edge.loose ? 0.82 : 1.05
  return edge.loose ? 0.56 : 0.78
}

export type BurstOptions = {
  lit?: ReadonlySet<string> | null
  kind?: PulseKind
  energy?: number
  hops?: number
  maxFanout?: number
  /** When true, only fires along edges whose target is in `lit` (when `lit` is set). */
  stayInLit?: boolean
}

/**
 * Fires a coordinated volley of action potentials outward from `originId`,
 * exciting the origin soma and launching staggered pulses down connected traces.
 */
export function triggerBurst(field: NeuralField, originId: string, opts: BurstOptions = {}): number {
  const edges = field.adj.get(originId)
  if (!edges || edges.length === 0) return 0

  const kind = opts.kind ?? 'focus'
  const energy = opts.energy ?? 1
  const hops = opts.hops ?? 2
  const maxFanout = opts.maxFanout ?? 14
  const lit = opts.lit ?? null

  excite(field, originId, energy, kind, true)

  const candidates = edges.filter((e) => !opts.stayInLit || !lit || lit.has(e.other))
  const sorted = [...candidates].sort((a, b) => {
    const score = (e: IncidentEdge) => (lit?.has(e.other) ? 4 : 0) + (e.inferred ? 2 : 0) + (e.loose ? 0 : 1)
    return score(b) - score(a)
  })

  const chosen = sorted.slice(0, maxFanout)
  const visited = new Set([originId])
  let launched = 0

  for (let i = 0; i < chosen.length; i++) {
    if (field.pulses.length >= MAX_PULSES) break
    const edge = chosen[i]
    const pulseKind: PulseKind = edge.inferred ? 'conflict' : kind
    field.pulses.push({
      id: field.nextId++,
      from: originId,
      to: edge.other,
      edgeKey: edge.edgeKey,
      rel: edge.rel,
      t: 0,
      delay: Math.min(i * 0.025, 0.22),
      speed: edgeSpeed(edge, pulseKind),
      energy,
      hopsLeft: hops,
      kind: pulseKind,
      visited,
    })
    if (i === 0) recordEvent(field, { from: originId, to: edge.other, rel: edge.rel, kind: pulseKind })
    launched++
  }
  return launched
}

export type StepOptions = {
  lit?: ReadonlySet<string> | null
  flagged?: ReadonlySet<string>
  /** When false, stops spawning new ambient waves while letting in-flight pulses finish. */
  ambient?: boolean
  rng?: () => number
}

/**
 * Advances the living neural field by `dt` seconds: moves in-flight impulses,
 * excites arriving somas, cascades multi-hop relays, and emits gentle ambient
 * brain activity and conflict sparks.
 */
export function stepNeuralField(field: NeuralField, rawDt: number, opts: StepOptions = {}): void {
  const dt = Math.max(0, Math.min(rawDt, 0.05))
  if (dt === 0) return

  const rng = opts.rng ?? Math.random
  const lit = opts.lit ?? null
  const ambient = opts.ambient ?? true

  // 1. Decay soma and axon excitations with a graceful Helios phosphor afterglow (~0.9s).
  const somaDecay = Math.exp(-dt * 1.55)
  for (const [id, level] of field.excitation) {
    const next = level * somaDecay
    if (next < 0.015) field.excitation.delete(id)
    else field.excitation.set(id, next)
  }
  const edgeDecay = Math.exp(-dt * 1.75)
  for (const [key, level] of field.edgeExcitation) {
    const next = level * edgeDecay
    if (next < 0.015) field.edgeExcitation.delete(key)
    else field.edgeExcitation.set(key, next)
  }

  // 2. Expand and prune ripples.
  const nextRipples: SomaRipple[] = []
  for (const ripple of field.ripples) {
    const t = ripple.t + dt * (ripple.kind === 'focus' ? 1.15 : 0.95)
    if (t < 1) nextRipples.push({ ...ripple, t })
  }
  field.ripples = nextRipples

  // 3. Advance impulses and relay across synapses on arrival.
  const surviving: SynapsePulse[] = []
  const spawned: SynapsePulse[] = []

  for (const pulse of field.pulses) {
    if (pulse.delay > 0) {
      surviving.push({ ...pulse, delay: Math.max(0, pulse.delay - dt) })
      continue
    }
    const prevEdge = field.edgeExcitation.get(pulse.edgeKey) ?? 0
    if (pulse.energy > prevEdge) field.edgeExcitation.set(pulse.edgeKey, Math.min(1, pulse.energy))

    const t = pulse.t + pulse.speed * dt
    if (t < 1) {
      surviving.push({ ...pulse, t })
      continue
    }
    // Signal arrived: strongly illuminate the receiving node before relaying onward.
    excite(field, pulse.to, Math.min(1, pulse.energy * 1.15), pulse.kind, pulse.energy >= 0.35)

    if (pulse.hopsLeft > 0 && pulse.energy > 0.35 && surviving.length + spawned.length < MAX_PULSES) {
      const incident = field.adj.get(pulse.to) ?? []
      const eligible = incident.filter((e) => !pulse.visited.has(e.other) && (!lit || lit.has(e.other)))
      if (eligible.length > 0) {
        const relayCount = pulse.kind === 'focus' && eligible.length > 1 ? 2 : 1
        const nextVisited = new Set(pulse.visited)
        nextVisited.add(pulse.to)
        const pool = [...eligible]
        for (let k = 0; k < relayCount && pool.length > 0; k++) {
          if (surviving.length + spawned.length >= MAX_PULSES) break
          const structural = pool.filter((e) => !e.loose)
          const pickFrom = structural.length > 0 && rng() < 0.72 ? structural : pool
          const chosen = pickFrom[Math.floor(rng() * pickFrom.length)]
          const idx = pool.indexOf(chosen)
          if (idx >= 0) pool.splice(idx, 1)
          const nextKind: PulseKind = chosen.inferred ? 'conflict' : pulse.kind
          spawned.push({
            id: field.nextId++,
            from: pulse.to,
            to: chosen.other,
            edgeKey: chosen.edgeKey,
            rel: chosen.rel,
            t: 0,
            // Brief 85ms synaptic delay so you visibly see the receiving node light up before firing onward.
            delay: 0.085 + 0.045 * k,
            speed: edgeSpeed(chosen, nextKind) * (0.9 + rng() * 0.2),
            energy: pulse.energy * 0.78,
            hopsLeft: pulse.hopsLeft - 1,
            kind: nextKind,
            visited: nextVisited,
          })
          if (k === 0) recordEvent(field, { from: pulse.to, to: chosen.other, rel: chosen.rel, kind: nextKind })
        }
      }
    }
  }

  field.pulses = [...surviving, ...spawned]

  if (!ambient) return

  // 4. Spontaneous ambient thought stream.
  field.ambientCooldown -= dt
  if (field.ambientCooldown <= 0 && field.pulses.length < MAX_PULSES - 6) {
    field.ambientCooldown = lit ? 0.36 + rng() * 0.26 : 0.28 + rng() * 0.24
    const litPool = lit ? [...lit].filter((id) => (field.adj.get(id)?.length ?? 0) > 0) : []
    const pool = litPool.length > 0 ? litPool : field.landmarks
    if (pool.length > 0) {
      const origin = pool[Math.floor(rng() * pool.length)]
      const incident = field.adj.get(origin) ?? []
      const candidates = lit ? incident.filter((e) => lit.has(e.other)) : incident
      const usable = candidates.length > 0 ? candidates : incident
      if (usable.length > 0) {
        const structural = usable.filter((e) => !e.loose)
        const pickFrom = structural.length > 0 && rng() < 0.78 ? structural : usable
        const chosen = pickFrom[Math.floor(rng() * pickFrom.length)]
        const kind: PulseKind = chosen.inferred ? 'conflict' : lit ? 'focus' : 'thought'
        excite(field, origin, 0.55, kind, false)
        field.pulses.push({
          id: field.nextId++,
          from: origin,
          to: chosen.other,
          edgeKey: chosen.edgeKey,
          rel: chosen.rel,
          t: 0,
          delay: 0,
          speed: edgeSpeed(chosen, kind) * (0.85 + rng() * 0.3),
          energy: lit ? 0.85 : 0.72,
          hopsLeft: 2,
          kind,
          visited: new Set([origin]),
        })
        recordEvent(field, { from: origin, to: chosen.other, rel: chosen.rel, kind })
      }
    }
  }

  // 5. Electric tension sparks along inferred conflict / staleness edges.
  field.conflictCooldown -= dt
  if (field.conflictCooldown <= 0 && field.inferredEdges.length > 0 && field.pulses.length < MAX_PULSES) {
    field.conflictCooldown = 0.95 + rng() * 0.7
    const visibleConflicts = lit
      ? field.inferredEdges.filter((e) => lit.has(e.from) && lit.has(e.to))
      : field.inferredEdges
    if (visibleConflicts.length > 0) {
      const edge = visibleConflicts[Math.floor(rng() * visibleConflicts.length)]
      const forward = rng() < 0.5
      const from = forward ? edge.from : edge.to
      const to = forward ? edge.to : edge.from
      excite(field, from, 0.7, 'conflict', false)
      field.pulses.push({
        id: field.nextId++,
        from,
        to,
        edgeKey: edge.edgeKey,
        rel: edge.rel,
        t: 0,
        delay: 0,
        speed: 1.15,
        energy: 0.9,
        hopsLeft: 0,
        kind: 'conflict',
        visited: new Set([from]),
      })
      recordEvent(field, { from, to, rel: edge.rel, kind: 'conflict' })
    }
  }
}

export type LabelCandidate = {
  id: string
  /** Center x in screen pixels. */
  x: number
  /** Center y in screen pixels. */
  y: number
  width: number
  height: number
  priority: number
  /** Selected and hovered labels always render even if another pill would touch them. */
  pinned?: boolean
}

/**
 * Picks non-overlapping screen-space labels in strict priority order so
 * landmarks never pile on top of one another.
 */
export function selectVisibleLabels<T extends LabelCandidate>(candidates: readonly T[], pad = 4): T[] {
  const ordered = [...candidates].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.priority - a.priority)
  const kept: T[] = []
  const boxes: { x0: number; y0: number; x1: number; y1: number }[] = []

  for (const item of ordered) {
    const x0 = item.x - item.width / 2 - pad
    const x1 = item.x + item.width / 2 + pad
    const y0 = item.y - item.height / 2 - pad
    const y1 = item.y + item.height / 2 + pad

    if (!item.pinned && boxes.some((b) => x0 < b.x1 && x1 > b.x0 && y0 < b.y1 && y1 > b.y0)) {
      continue
    }
    kept.push(item)
    boxes.push({ x0, y0, x1, y1 })
  }
  return kept
}

export type Camera = { x: number; y: number; k: number }

/** Exponentially eases the camera toward `target`, snapping cleanly once settled. */
export function stepCamera(current: Camera, target: Camera, dt: number, rate = 8): { camera: Camera; settled: boolean } {
  const alpha = 1 - Math.exp(-Math.max(0, dt) * rate)
  const x = current.x + (target.x - current.x) * alpha
  const y = current.y + (target.y - current.y) * alpha
  const k = current.k + (target.k - current.k) * alpha
  const settled = Math.abs(target.x - x) < 0.25 && Math.abs(target.y - y) < 0.25 && Math.abs(target.k - k) < 0.002
  return settled ? { camera: { ...target }, settled: true } : { camera: { x, y, k }, settled: false }
}
