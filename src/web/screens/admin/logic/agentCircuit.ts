// Pure logic for the Agents 3D octilinear PCB overview:
// maps live backend cases into circuit branches, computes strict 0°/45°/90°
// parallel bus routes around the central Helios orb, and answers Supervisor
// Orb questions against real live cases. No React, no DOM.
import { ACTION_EVENTS, describeCall } from '../../../../domain/agents'
import type { Person, Stay } from '../data'
import type { ActionEventRow, HeldRow, LiveCase } from './agents'
import type { CaseRow } from './cases'

export type CircuitStatus = 'takeover' | 'approval' | 'working' | 'solved' | 'paused'
export type CircuitFilter = 'all' | 'takeover' | 'approval' | 'working' | 'solved'

export type BoardPoint = { x: number; y: number }

export type CircuitBranch = {
  id: string
  c: CaseRow
  guest: string
  unit: string
  stay: Stay | null
  channel: 'chat' | 'voice'
  status: CircuitStatus
  held: HeldRow[]
  doing: string | null
  takenOverBy: string | null
  /** Short human-readable summary of why the branch is in its current state. */
  summary: string
}

export type RoutedBranch = {
  id: string
  pts: BoardPoint[]
  companion: BoardPoint[]
  end: BoardPoint
  phase: number
  speed: number
}

export type DormantLine = {
  pts: BoardPoint[]
  alpha: number
}

export type SupervisorReply = {
  text: string
  caseIds: string[]
}

/** Central Helios anchor in 2D PCB board coordinates before 3D macro projection. */
export const ORB_BOARD: BoardPoint = { x: 0.02, y: -0.16 }

const STATUS_PRIORITY: Record<CircuitStatus, number> = {
  takeover: 0,
  approval: 1,
  working: 2,
  solved: 3,
  paused: 4,
}

const MAX_SOLVED_BRANCHES = 6

/**
 * Build the circuit branches shown on the board from live agent cases plus
 * open human-taken-over cases and the newest solved cases.
 */
export function buildCircuitBranches(input: {
  cases: readonly CaseRow[]
  live: readonly LiveCase[]
  actions: readonly ActionEventRow[]
  labels: ReadonlyMap<string, { guest: string; unit: string }>
  stays?: ReadonlyMap<string, Stay>
  people?: ReadonlyMap<string, Person>
}): CircuitBranch[] {
  const { cases, live, actions, labels, stays, people } = input

  const newestAction = new Map<string, ActionEventRow>()
  for (const a of actions) {
    if (!a.case_id) continue
    if (a.kind !== ACTION_EVENTS.called && a.kind !== ACTION_EVENTS.refused) continue
    const prev = newestAction.get(a.case_id)
    if (!prev || a.occurred_at > prev.occurred_at) newestAction.set(a.case_id, a)
  }

  const out: CircuitBranch[] = []
  const seen = new Set<string>()

  const makeBranch = (c: CaseRow, status: CircuitStatus, liveEntry?: LiveCase): CircuitBranch => {
    const stay = c.reservation_resource_id ? (stays?.get(c.reservation_resource_id) ?? null) : null
    const lbl = labels.get(c.id)
    const guest = lbl?.guest ?? stay?.guestName ?? 'Guest'
    const unit = lbl?.unit ?? stay?.unitName ?? ''
    const held = liveEntry?.held ?? []
    const doing = liveEntry?.doing ?? newestAction.get(c.id)?.summary ?? null
    const takenOverBy = c.taken_over_by_id ? (people?.get(c.taken_over_by_id)?.name ?? 'A colleague') : null

    const summary = buildSummary(c, status, held, doing, takenOverBy)
    return {
      id: c.id,
      c,
      guest,
      unit,
      stay,
      channel: liveEntry?.channel ?? 'chat',
      status,
      held,
      doing,
      takenOverBy,
      summary,
    }
  }

  // 1. All live agent-tracked cases
  for (const l of live) {
    seen.add(l.c.id)
    const status: CircuitStatus =
      l.status === 'approval'
        ? 'approval'
        : l.status === 'needs_you'
          ? 'takeover'
          : l.status === 'paused' || l.status === 'off'
            ? 'paused'
            : 'working'
    out.push(makeBranch(l.c, status, l))
  }

  // 2. Open cases taken over by a human colleague (shown in calm desaturated gray)
  const takenOver = cases
    .filter((c) => !seen.has(c.id) && c.status !== 'resolved' && c.taken_over_by_id !== null)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
  for (const c of takenOver) {
    seen.add(c.id)
    out.push(makeBranch(c, 'paused'))
  }

  // 3. Most recently solved cases (calm settled #DDF299 traces)
  const solved = cases
    .filter((c) => !seen.has(c.id) && c.status === 'resolved')
    .sort((a, b) => (b.resolved_at ?? b.created_at).localeCompare(a.resolved_at ?? a.created_at))
    .slice(0, MAX_SOLVED_BRANCHES)
  for (const c of solved) {
    seen.add(c.id)
    out.push(makeBranch(c, 'solved'))
  }

  return out.sort((a, b) => STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status] || b.c.created_at.localeCompare(a.c.created_at))
}

function buildSummary(c: CaseRow, status: CircuitStatus, held: readonly HeldRow[], doing: string | null, takenOverBy: string | null): string {
  if (status === 'approval' && held[0]) {
    return `Held for approval — ${describeCall(held[0].tool, held[0].args)}. ${held[0].why}.`
  }
  if (status === 'takeover') {
    return c.handover_note || doing || 'Agent handed this case over and needs a person to step in.'
  }
  if (status === 'paused') {
    if (takenOverBy) return `Taken over by ${takenOverBy} — agent flow is paused on this branch.`
    if (c.agent_paused_at) return 'Agent paused on this case — waiting until resumed or taken over.'
    return 'Agent switch is currently off for this channel — new messages route to people.'
  }
  if (status === 'solved') {
    return doing || c.handover_note || 'Resolved and closed.'
  }
  return doing || 'Agent is actively following this case.'
}

export function circuitCounts(branches: readonly CircuitBranch[]) {
  return {
    all: branches.length,
    takeover: branches.filter((b) => b.status === 'takeover').length,
    approval: branches.filter((b) => b.status === 'approval').length,
    working: branches.filter((b) => b.status === 'working').length,
    solved: branches.filter((b) => b.status === 'solved').length,
    paused: branches.filter((b) => b.status === 'paused').length,
  }
}

export function matchesCircuitFilter(b: CircuitBranch, filter: CircuitFilter): boolean {
  if (filter === 'all') return true
  return b.status === filter
}

// ---- Strict Octilinear (0° / 45° / 90°) Parallel PCB Bus Router ----------------------

function octiBus(startX: number, startY: number, steps: readonly [number, number][]): BoardPoint[] {
  const pts: BoardPoint[] = [{ x: startX, y: startY }]
  let x = startX
  let y = startY
  for (const [dx, dy] of steps) {
    x += dx
    y += dy
    pts.push({ x, y })
  }
  return pts
}

/** Perpendicular offset of a 2D polyline (used for crisp differential-pair companion hairlines). */
export function offsetPolyline(pts: readonly BoardPoint[], offset: number): BoardPoint[] {
  if (Math.abs(offset) < 1e-5 || pts.length < 2) return pts.map((p) => ({ x: p.x, y: p.y }))
  const out: BoardPoint[] = []
  for (let i = 0; i < pts.length; i++) {
    let nx: number
    let ny: number
    if (i === 0) {
      const dx = pts[1].x - pts[0].x
      const dy = pts[1].y - pts[0].y
      const l = Math.hypot(dx, dy) || 1
      nx = -dy / l
      ny = dx / l
    } else if (i === pts.length - 1) {
      const dx = pts[i].x - pts[i - 1].x
      const dy = pts[i].y - pts[i - 1].y
      const l = Math.hypot(dx, dy) || 1
      nx = -dy / l
      ny = dx / l
    } else {
      const dx1 = pts[i].x - pts[i - 1].x
      const dy1 = pts[i].y - pts[i - 1].y
      const l1 = Math.hypot(dx1, dy1) || 1
      const dx2 = pts[i + 1].x - pts[i].x
      const dy2 = pts[i + 1].y - pts[i].y
      const l2 = Math.hypot(dx2, dy2) || 1
      const n1x = -dy1 / l1
      const n1y = dx1 / l1
      const n2x = -dy2 / l2
      const n2y = dx2 / l2
      const bx = n1x + n2x
      const by = n1y + n2y
      const bl = Math.hypot(bx, by)
      if (bl < 1e-4) {
        nx = n1x
        ny = n1y
      } else {
        const ux = bx / bl
        const uy = by / bl
        const dot = Math.max(0.45, ux * n1x + uy * n1y)
        nx = ux / dot
        ny = uy / dot
      }
    }
    out.push({ x: pts[i].x + nx * offset, y: pts[i].y + ny * offset })
  }
  return out
}

/**
 * Dynamically route any set of live circuit branches into 3 strict octilinear
 * (0°/45°/90°) parallel PCB bus highways emerging shoulder-to-shoulder from Helios:
 *   - South trunk: takeover (red) peeling west first, then working fanning SW/S/SE
 *   - East bus: approval peeling upper-right first, then working/solved stepping SE
 *   - North bus: overflow solved & paused splitting symmetrically NW/NE
 */
export function routeCircuitBranches(branches: readonly CircuitBranch[]): RoutedBranch[] {
  if (branches.length === 0) return []
  const ox = ORB_BOARD.x
  const oy = ORB_BOARD.y
  const sp = 0.028
  const companionGap = 0.0085

  // Partition branches cleanly across the 3 parallel buses by semantic role
  const south: CircuitBranch[] = []
  const east: CircuitBranch[] = []
  const north: CircuitBranch[] = []

  const takeovers = branches.filter((b) => b.status === 'takeover')
  const approvals = branches.filter((b) => b.status === 'approval')
  const workings = branches.filter((b) => b.status === 'working')
  const solveds = branches.filter((b) => b.status === 'solved')
  const pauseds = branches.filter((b) => b.status === 'paused')

  // Takeovers lead the outermost left lanes of the South trunk so red paths always stand out west
  for (const b of takeovers) south.push(b)
  // Approvals lead the top lanes of the East horizontal bus
  for (const b of approvals) east.push(b)

  // Distribute working cases across South trunk + East bus to keep both highways balanced
  workings.forEach((b, idx) => {
    if (south.length < 5 && (idx !== 3 || east.length >= 4)) south.push(b)
    else if (east.length < 5) east.push(b)
    else south.push(b)
  })

  // Distribute solved cases across East lower lanes, South right edge, and North NE
  solveds.forEach((b, idx) => {
    if (idx === 0 && east.length < 5) east.push(b)
    else if (idx === 1 && south.length < 6) south.push(b)
    else if (north.length < 4) north.push(b)
    else east.push(b)
  })

  // Paused cases route onto North NW or outer South lane
  pauseds.forEach((b) => {
    if (north.length < 4) north.unshift(b)
    else south.push(b)
  })

  const routed: RoutedBranch[] = []
  let idxCounter = 0

  // 1) SOUTH PARALLEL VERTICAL TRUNK
  const sCount = south.length
  const sCenter = (sCount - 1) * 0.5
  const westPeelCount = Math.max(takeovers.length, Math.min(2, Math.floor(sCount / 2)))
  south.forEach((b, i) => {
    const startX = ox + (i - sCenter) * sp
    let pts: BoardPoint[]

    if (i < westPeelCount) {
      // Outermost left lanes: parallel vertical drop -> 45° peel SW -> parallel horizontal west
      const drop = 0.14 + i * 0.14
      const diag = 0.14 + i * 0.04
      const west = Math.max(0.38, 0.58 - i * 0.08)
      pts = octiBus(startX, oy, [
        [0, drop],
        [-diag, diag],
        [-west, 0],
      ])
    } else if (i === sCount - 1 && sCount >= 4) {
      // Outermost right lane of South trunk: parallel vertical drop -> 45° peel SE -> horizontal east
      pts = octiBus(startX, oy, [
        [0, 0.32],
        [0.24, 0.24],
        [0.32, 0],
      ])
    } else {
      // Inner South trunk lanes: stay shoulder-to-shoulder through synchronized 45° miter jog SW!
      const innerIdx = i - westPeelCount
      const dropBeforeJog = 0.34 + innerIdx * sp
      const jog = 0.12
      const lowerDrop = 0.12 + Math.min(2, innerIdx) * 0.06
      const peelRight = innerIdx >= Math.max(2, sCount - westPeelCount - 2) && sCount >= 5
      if (peelRight) {
        pts = octiBus(startX, oy, [
          [0, dropBeforeJog],
          [-jog, jog],
          [0, lowerDrop],
          [0.09, 0.09],
          [0.14, 0],
        ])
      } else {
        const peel = Math.max(0.09, 0.12 - innerIdx * 0.02)
        const westRun = Math.max(0.10, 0.36 - innerIdx * 0.22)
        pts = octiBus(startX, oy, [
          [0, dropBeforeJog],
          [-jog, jog],
          [0, lowerDrop],
          [-peel, peel],
          [-westRun, 0],
        ])
      }
    }

    const n = idxCounter++
    routed.push({
      id: b.id,
      pts,
      companion: offsetPolyline(pts, companionGap),
      end: pts[pts.length - 1],
      phase: (n * 0.31) % 1,
      speed: 0.165 + (n % 4) * 0.02,
    })
  })

  // 2) EAST PARALLEL HORIZONTAL BUS
  const eCount = east.length
  const eCenter = (eCount - 1) * 0.5
  east.forEach((b, i) => {
    const startY = oy + (i - eCenter) * sp
    let pts: BoardPoint[]
    if (i === 0) {
      // Top lane peels NE -> horizontal east
      pts = octiBus(ox, startY, [
        [0.26, 0],
        [0.10, -0.10],
        [0.44, 0],
      ])
    } else {
      // Synchronized miter-offset 45° bends SE -> parallel horizontal east rails
      const stepIdx = i - 1
      const eastBeforeBend = Math.max(0.16, 0.32 - stepIdx * sp)
      const diag = 0.12 + stepIdx * 0.12
      const eastTail = Math.max(0.16, 0.38 - stepIdx * 0.08)
      pts = octiBus(ox, startY, [
        [eastBeforeBend, 0],
        [diag, diag],
        [eastTail, 0],
      ])
    }
    const n = idxCounter++
    routed.push({
      id: b.id,
      pts,
      companion: offsetPolyline(pts, companionGap),
      end: pts[pts.length - 1],
      phase: (n * 0.31) % 1,
      speed: 0.165 + (n % 4) * 0.02,
    })
  })

  // 3) NORTH PARALLEL VERTICAL BUS (splitting symmetrically NW and NE at 45°)
  const nCount = north.length
  const nCenter = (nCount - 1) * 0.5
  north.forEach((b, i) => {
    const startX = ox + (i - nCenter) * sp
    const goLeft = i < Math.ceil(nCount / 2)
    const rise = 0.22 + (goLeft ? i : nCount - 1 - i) * 0.06
    const diag = 0.18
    const tail = goLeft ? -0.40 : 0.38
    const pts = octiBus(startX, oy, [
      [0, -rise],
      [goLeft ? -diag : diag, -diag],
      [tail, 0],
    ])
    const n = idxCounter++
    routed.push({
      id: b.id,
      pts,
      companion: offsetPolyline(pts, companionGap),
      end: pts[pts.length - 1],
      phase: (n * 0.31) % 1,
      speed: 0.165 + (n % 4) * 0.02,
    })
  })

  return routed
}

/**
 * Pure dormant monochrome octilinear PCB substrate highways (strictly 0°/45°/90°,
 * zero scattered background dots or hollow rings).
 */
export function buildDormantHighways(): DormantLine[] {
  const lines: DormantLine[] = []
  const highwayX = [-1.24, -1.00, -0.78, -0.54, -0.34, 0.24, 0.48, 0.72, 0.96, 1.20]
  highwayX.forEach((sx, hi) => {
    const y1 = -0.82 + (hi % 3) * 0.18
    const jog1 = (hi % 2 === 0 ? 1 : -1) * (0.14 + (hi % 4) * 0.04)
    const y2 = 0.06 + ((hi * 0.17) % 0.34)
    const jog2 = -jog1 * 0.75
    const count = 3 + (hi % 3)
    for (let k = 0; k < count; k++) {
      const off = (k - (count - 1) * 0.5) * 0.017
      const mShift = off * Math.sign(jog1)
      lines.push({
        pts: [
          { x: sx + off, y: -1.65 },
          { x: sx + off, y: y1 + mShift },
          { x: sx + off + jog1, y: y1 + mShift + Math.abs(jog1) },
          { x: sx + off + jog1, y: y2 - mShift },
          { x: sx + off + jog1 + jog2, y: y2 - mShift + Math.abs(jog2) },
          { x: sx + off + jog1 + jog2, y: 1.45 },
        ],
        alpha: 0.058 + (k === 0 ? 0.036 : 0) + ((hi + k) % 3) * 0.008,
      })
    }
  })
  return lines
}

// ---- Supervisor Orb Q&A Engine over Real Live Cases ----------------------------------

export function starterPromptsFor(branches: readonly CircuitBranch[]): string[] {
  const prompts = ['Which agents are stuck right now?', 'What needs my approval right now?', 'What has been solved recently?']
  const firstPriority = branches.find((b) => b.status === 'takeover') ?? branches.find((b) => b.status === 'approval')
  if (firstPriority) {
    const firstName = firstPriority.guest.split(' ')[0]
    prompts.splice(1, 0, `What is happening with ${firstName}?`)
  }
  return prompts
}

export function answerSupervisorQuestion(queryRaw: string, branches: readonly CircuitBranch[]): SupervisorReply {
  const q = queryRaw.trim().toLowerCase()
  const by = (s: CircuitStatus) => branches.filter((b) => b.status === s)

  if (!branches.length) {
    return { text: 'No cases are on the circuit board right now — all agents are idle and ready.', caseIds: [] }
  }

  if (q.includes('stuck') || q.includes('block') || q.includes('red') || q.includes('takeover') || q.includes('urgent')) {
    const stuck = by('takeover')
    if (!stuck.length) {
      return { text: 'No agents are currently blocked or waiting for human takeover.', caseIds: [] }
    }
    const lines = stuck.map((b) => `• ${b.guest}${b.unit ? ` (${b.unit})` : ''}: ${b.c.title} — ${b.summary}`).join('\n')
    return {
      text: `${stuck.length} agent${stuck.length > 1 ? 's need' : ' needs'} human takeover right now:\n${lines}`,
      caseIds: stuck.map((b) => b.id),
    }
  }

  if (q.includes('approv') || q.includes('hold') || q.includes('held') || q.includes('wait')) {
    const held = by('approval')
    if (!held.length) {
      return { text: 'Nothing is waiting for your approval right now.', caseIds: [] }
    }
    const lines = held.map((b) => `• ${b.guest}${b.unit ? ` (${b.unit})` : ''} — ${b.summary}`).join('\n')
    return {
      text: `${held.length} agent${held.length > 1 ? 's are' : ' is'} holding an action for approval:\n${lines}`,
      caseIds: held.map((b) => b.id),
    }
  }

  if (q.includes('solved') || q.includes('resolved') || q.includes('done') || q.includes('last hour') || q.includes('finished')) {
    const solved = by('solved')
    if (!solved.length) {
      return { text: 'No recently solved cases are on the board yet.', caseIds: [] }
    }
    const lines = solved.map((b) => `• ${b.guest}${b.unit ? ` (${b.unit})` : ''} — ${b.c.title}`).join('\n')
    return {
      text: `${solved.length} recently solved case${solved.length > 1 ? 's' : ''}:\n${lines}`,
      caseIds: solved.map((b) => b.id),
    }
  }

  if (q.includes('pause') || q.includes('human') || q.includes('colleague')) {
    const paused = by('paused')
    if (!paused.length) {
      return { text: 'No branches are currently paused or taken over by a colleague.', caseIds: [] }
    }
    const lines = paused.map((b) => `• ${b.guest}${b.unit ? ` (${b.unit})` : ''} — ${b.summary}`).join('\n')
    return {
      text: `${paused.length} branch${paused.length > 1 ? 'es are' : ' is'} currently paused:\n${lines}`,
      caseIds: paused.map((b) => b.id),
    }
  }

  // Match any guest name, unit, case id, title, or summary keyword
  const words = q.split(/[^a-z0-9]+/).filter((w) => w.length > 2)
  const matched = branches.filter((b) => {
    const hay = `${b.id} ${b.guest} ${b.unit} ${b.c.title} ${b.summary} ${b.doing ?? ''}`.toLowerCase()
    return words.some((w) => hay.includes(w))
  })
  if (matched.length > 0) {
    const top = matched.slice(0, 4)
    const lines = top.map((b) => `• ${b.guest}${b.unit ? ` (${b.unit})` : ''}: ${b.c.title} — ${b.summary}`).join('\n')
    return {
      text: `Found ${matched.length} matching branch${matched.length > 1 ? 'es' : ''}:\n${lines}`,
      caseIds: top.map((b) => b.id),
    }
  }

  const c = circuitCounts(branches)
  const priority = [...by('takeover'), ...by('approval')].map((b) => b.id)
  return {
    text: `Live board: ${c.takeover} needing takeover, ${c.approval} waiting for approval, ${c.working} working, ${c.solved} solved, and ${c.paused} paused.${priority.length ? ` Illuminating the ${priority.length} priority branch${priority.length > 1 ? 'es' : ''}.` : ''}`,
    caseIds: priority,
  }
}
