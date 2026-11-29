// Pure 3D architectural layout & AI Brain query engine for the Playbook Brain:
// organizes company knowledge into 6 clean spatial sector decks around the
// central Helios AI core (Places, Knowledge, People & teams, Equipment, Topics,
// Rules & workflows) with labeled sub-bays, strict octilinear core buses, and
// real-time Q&A over the live Brain graph. No React, no Canvas API.
import {
  CLASSES,
  TOPICS,
  briefFor,
  isA,
  type Brain,
  type BrainEdge,
  type BrainNode,
  type ClassId,
  type TopicId,
} from '../../../../domain/playbook'
import { offsetPolyline, type BoardPoint } from './agentCircuit'
import { GROUPS, groupOf, type GroupId, type Shape } from './brain'

export type SectorSubBay = {
  id: string
  label: string
  /** Sub-bay rectangle in 2D PCB board coordinates (inside its parent sector deck). */
  x0: number
  y0: number
  x1: number
  y1: number
  count: number
}

export type BrainSector = {
  id: GroupId
  code: string
  label: string
  tagline: string
  shape: Shape
  /** Center of the extruded 3D sector deck in board coordinates. */
  cx: number
  cy: number
  /** Width and depth of the deck in board coordinates. */
  w: number
  h: number
  x0: number
  y0: number
  x1: number
  y1: number
  /** Port point on the deck's edge where the main Helios optical bus docks. */
  port: BoardPoint
  /** Screen anchor point for the floating glass sector header card. */
  headerAnchor: BoardPoint
  /** Logical sub-bays etched onto the deck surface. */
  bays: SectorSubBay[]
  nodeIds: string[]
  total: number
  aiReadableCount: number
  alertCount: number
}

export type PlacedNode = {
  id: string
  group: GroupId
  bayId: string
  /** 2D position on the obsidian board (inside its sector deck). */
  board: BoardPoint
  /** Physical 3D pillar height above the sector deck surface. */
  height: number
  /** Footprint radius on the sector deck. */
  radius: number
  /** Whether this node is a primary architectural landmark (city, property, team, topic). */
  landmark: boolean
}

export type SectorBus = {
  id: string
  from: GroupId | 'core'
  to: GroupId | 'core'
  pts: BoardPoint[]
  companion: BoardPoint[]
  primary: boolean
  phase: number
  speed: number
}

export type BrainArchitecture = {
  core: BoardPoint
  sectors: BrainSector[]
  sectorById: Map<GroupId, BrainSector>
  placed: Map<string, PlacedNode>
  buses: SectorBus[]
  /** Structural intra-sector edges that stay faintly etched even in Overview mode. */
  structuralEdges: BrainEdge[]
  /** Conflict / staleness inferred edges that arch in 3D crimson above the board. */
  conflictEdges: BrainEdge[]
  /** Adjacency list across all edges for fast hover/selection highlighting. */
  neighbors: Map<string, Set<string>>
  degree: Map<string, number>
}

export type BrainAnswer = {
  text: string
  /** All nodes across the 6 sectors to illuminate on the 3D model. */
  nodeIds: string[]
  /** Highlighted clickable jump targets shown in the Ask Brain drawer. */
  jumps: { id: string; label: string; group: GroupId; badge?: string }[]
}

/** Central Helios AI Core pedestal position in board coordinates. */
export const BRAIN_CORE_BOARD: BoardPoint = { x: 0, y: -0.02 }

/** Deck geometry for all 6 logical groups, with generous optical bus channels between every slab. */
const SECTOR_SPECS: Record<
  GroupId,
  {
    code: string
    tagline: string
    cx: number
    cy: number
    w: number
    h: number
    port: BoardPoint
    headerAnchor: BoardPoint
  }
> = {
  place: {
    code: '01',
    tagline: 'Cities, properties, buildings & units',
    cx: -0.62,
    cy: -0.49,
    w: 0.86,
    h: 0.4,
    port: { x: -0.28, y: -0.29 },
    headerAnchor: { x: -1.03, y: -0.715 },
  },
  actor: {
    code: '03',
    tagline: 'Teams, colleagues, partners & owners',
    cx: 0.62,
    cy: -0.49,
    w: 0.86,
    h: 0.4,
    port: { x: 0.28, y: -0.29 },
    headerAnchor: { x: 0.21, y: -0.715 },
  },
  equipment: {
    code: '04',
    tagline: 'Boilers, smart locks, routers & gear',
    cx: -0.74,
    cy: -0.01,
    w: 0.68,
    h: 0.36,
    port: { x: -0.4, y: -0.01 },
    headerAnchor: { x: -1.06, y: -0.212 },
  },
  guidance: {
    code: '06',
    tagline: 'Playbook rules & automated workflows',
    cx: 0.74,
    cy: -0.01,
    w: 0.68,
    h: 0.36,
    port: { x: 0.4, y: -0.01 },
    headerAnchor: { x: 0.42, y: -0.212 },
  },
  knowledge: {
    code: '02 · CORE',
    tagline: 'Team notes, place facts, past jobs & mailbox',
    cx: -0.44,
    cy: 0.5,
    w: 1.08,
    h: 0.44,
    port: { x: -0.1, y: 0.28 },
    headerAnchor: { x: -0.96, y: 0.258 },
  },
  topic: {
    code: '05',
    tagline: 'Operational subjects linking guest issues',
    cx: 0.64,
    cy: 0.5,
    w: 0.84,
    h: 0.44,
    port: { x: 0.26, y: 0.28 },
    headerAnchor: { x: 0.24, y: 0.258 },
  },
}

const STRUCTURAL_RELS = new Set(['part_of', 'member_of', 'runs_as'])
const INFERRED_RELS = new Set(['disagrees_with', 'newer_than'])

/** Places items cleanly inside a rectangular sub-bay on a deterministic, non-overlapping micro-grid. */
function placeGrid(
  items: readonly BrainNode[],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  opts: {
    maxCols?: number
    padX?: number
    padTop?: number
    padBottom?: number
  } = {},
): Map<string, BoardPoint> {
  const out = new Map<string, BoardPoint>()
  const n = items.length
  if (n === 0) return out

  const padX = opts.padX ?? 0.036
  const padTop = opts.padTop ?? 0.056
  const padBottom = opts.padBottom ?? 0.028
  const innerW = Math.max(0.05, x1 - x0 - padX * 2)
  const innerH = Math.max(0.04, y1 - y0 - padTop - padBottom)
  const aspect = innerW / innerH

  const naturalCols = Math.max(1, Math.round(Math.sqrt(n * aspect)))
  const cols = Math.min(n, opts.maxCols ? Math.min(opts.maxCols, naturalCols) : naturalCols)
  const rows = Math.ceil(n / cols)

  for (let i = 0; i < n; i++) {
    const col = i % cols
    const row = Math.floor(i / cols)
    const rowCount = row === rows - 1 ? n - row * cols : cols
    const u = rowCount === 1 ? 0.5 : col / (rowCount - 1)
    const v = rows === 1 ? 0.5 : row / (rows - 1)
    out.set(items[i].id, {
      x: x0 + padX + u * innerW,
      y: y0 + padTop + v * innerH,
    })
  }
  return out
}

function pillarHeightOf(cls: ClassId, degree: number, flagged: boolean): number {
  const degBoost = Math.min(0.018, Math.log2(degree + 1) * 0.0045)
  const flagBoost = flagged ? 0.016 : 0
  switch (cls) {
    case 'city':
      return 0.056 + degBoost
    case 'property':
      return 0.042 + degBoost
    case 'building':
      return 0.026 + degBoost * 0.6
    case 'unit':
      return 0.032 + degBoost * 0.7 + flagBoost
    case 'topic':
      return 0.032 + degBoost * 0.9
    case 'team':
      return 0.042 + degBoost * 0.7
    case 'rule':
      return 0.03 + degBoost * 0.6
    case 'workflow':
      return 0.028 + degBoost * 0.6
    case 'equipment':
      return 0.022 + flagBoost + degBoost * 0.4
    default:
      return 0.018 + flagBoost + degBoost * 0.35
  }
}

function footprintOf(cls: ClassId): number {
  switch (cls) {
    case 'city':
      return 12
    case 'property':
      return 9.5
    case 'topic':
      return 8.5
    case 'team':
      return 8.5
    case 'unit':
      return 7.5
    case 'building':
      return 6.5
    case 'rule':
    case 'workflow':
      return 6.5
    default:
      return 5.4
  }
}

function isPrimaryLandmark(cls: ClassId): boolean {
  return cls === 'city' || cls === 'property' || cls === 'topic' || cls === 'team'
}

/** Routes strict 0°/45°/90° differential-pair optical bus highways from each sector into the central Helios Core. */
function buildSectorBuses(): SectorBus[] {
  const c = BRAIN_CORE_BOARD
  const defs: { id: string; from: GroupId | 'core'; to: GroupId | 'core'; pts: BoardPoint[]; primary: boolean }[] = [
    // Primary core trunks (each sector -> Helios AI Core)
    {
      id: 'core-place',
      from: 'place',
      to: 'core',
      primary: true,
      pts: [
        { x: -0.28, y: -0.29 },
        { x: -0.21, y: -0.22 },
        { x: -0.12, y: -0.22 },
        { x: -0.05, y: -0.15 },
        { x: c.x - 0.05, y: c.y },
      ],
    },
    {
      id: 'core-actor',
      from: 'actor',
      to: 'core',
      primary: true,
      pts: [
        { x: 0.28, y: -0.29 },
        { x: 0.21, y: -0.22 },
        { x: 0.12, y: -0.22 },
        { x: 0.05, y: -0.15 },
        { x: c.x + 0.05, y: c.y },
      ],
    },
    {
      id: 'core-equipment',
      from: 'equipment',
      to: 'core',
      primary: true,
      pts: [
        { x: -0.4, y: -0.01 },
        { x: -0.24, y: -0.01 },
        { x: -0.23, y: -0.02 },
        { x: c.x - 0.08, y: c.y },
      ],
    },
    {
      id: 'core-guidance',
      from: 'guidance',
      to: 'core',
      primary: true,
      pts: [
        { x: 0.4, y: -0.01 },
        { x: 0.24, y: -0.01 },
        { x: 0.23, y: -0.02 },
        { x: c.x + 0.08, y: c.y },
      ],
    },
    {
      id: 'core-knowledge',
      from: 'knowledge',
      to: 'core',
      primary: true,
      pts: [
        { x: -0.1, y: 0.28 },
        { x: -0.1, y: 0.18 },
        { x: -0.04, y: 0.12 },
        { x: c.x - 0.04, y: c.y + 0.06 },
      ],
    },
    {
      id: 'core-topic',
      from: 'topic',
      to: 'core',
      primary: true,
      pts: [
        { x: 0.26, y: 0.28 },
        { x: 0.26, y: 0.21 },
        { x: 0.14, y: 0.09 },
        { x: c.x + 0.05, y: c.y + 0.05 },
      ],
    },
    // Inter-sector architectural ring channels (representing ontology flow)
    {
      id: 'place-equipment',
      from: 'place',
      to: 'equipment',
      primary: false,
      pts: [
        { x: -0.74, y: -0.29 },
        { x: -0.74, y: -0.19 },
      ],
    },
    {
      id: 'equipment-knowledge',
      from: 'equipment',
      to: 'knowledge',
      primary: false,
      pts: [
        { x: -0.72, y: 0.17 },
        { x: -0.72, y: 0.28 },
      ],
    },
    {
      id: 'knowledge-topic',
      from: 'knowledge',
      to: 'topic',
      primary: false,
      pts: [
        { x: 0.1, y: 0.5 },
        { x: 0.22, y: 0.5 },
      ],
    },
    {
      id: 'topic-guidance',
      from: 'topic',
      to: 'guidance',
      primary: false,
      pts: [
        { x: 0.72, y: 0.28 },
        { x: 0.72, y: 0.17 },
      ],
    },
    {
      id: 'guidance-actor',
      from: 'guidance',
      to: 'actor',
      primary: false,
      pts: [
        { x: 0.74, y: -0.19 },
        { x: 0.74, y: -0.29 },
      ],
    },
    {
      id: 'place-actor',
      from: 'place',
      to: 'actor',
      primary: false,
      pts: [
        { x: -0.19, y: -0.49 },
        { x: 0.19, y: -0.49 },
      ],
    },
  ]

  return defs.map((d, i) => ({
    ...d,
    companion: offsetPolyline(d.pts, d.primary ? 0.008 : 0.006),
    phase: (i * 0.23) % 1,
    speed: d.primary ? 0.2 + (i % 3) * 0.025 : 0.13 + (i % 3) * 0.02,
  }))
}

/**
 * Builds the full deterministic 3D architectural Brain model:
 * every node gets a non-overlapping coordinate inside its logical sector deck
 * and sub-bay, with clean hierarchical ordering inside Places, Knowledge,
 * Equipment, People & teams, Topics, and Rules & workflows.
 */
export function buildBrainArchitecture(brain: Brain): BrainArchitecture {
  const flagged = new Set(brain.findings.flatMap((f) => f.nodeIds))
  const byId = new Map(brain.nodes.map((n) => [n.id, n]))
  const neighbors = new Map<string, Set<string>>()
  const degree = new Map<string, number>()

  for (const node of brain.nodes) {
    neighbors.set(node.id, new Set())
    degree.set(node.id, 0)
  }

  const structuralEdges: BrainEdge[] = []
  const conflictEdges: BrainEdge[] = []
  const partOfParent = new Map<string, string>()
  const memberOfTeam = new Map<string, string>()
  const ruleToWorkflow = new Map<string, string>()

  for (const edge of brain.edges) {
    if (!byId.has(edge.from) || !byId.has(edge.to)) continue
    neighbors.get(edge.from)!.add(edge.to)
    neighbors.get(edge.to)!.add(edge.from)
    degree.set(edge.from, (degree.get(edge.from) ?? 0) + 1)
    degree.set(edge.to, (degree.get(edge.to) ?? 0) + 1)

    if (edge.rel === 'part_of') partOfParent.set(edge.from, edge.to)
    if (edge.rel === 'member_of') memberOfTeam.set(edge.from, edge.to)
    if (edge.rel === 'runs_as') ruleToWorkflow.set(edge.from, edge.to)

    if (STRUCTURAL_RELS.has(edge.rel)) structuralEdges.push(edge)
    if (INFERRED_RELS.has(edge.rel)) conflictEdges.push(edge)
  }

  const byGroup = new Map<GroupId, BrainNode[]>()
  for (const g of GROUPS) byGroup.set(g.id, [])
  for (const node of brain.nodes) byGroup.get(groupOf(node.class))!.push(node)

  const placed = new Map<string, PlacedNode>()
  const sectors: BrainSector[] = []

  const putNode = (node: BrainNode, group: GroupId, bayId: string, board: BoardPoint) => {
    const deg = degree.get(node.id) ?? 0
    placed.set(node.id, {
      id: node.id,
      group,
      bayId,
      board,
      height: pillarHeightOf(node.class, deg, flagged.has(node.id)),
      radius: footprintOf(node.class),
      landmark: isPrimaryLandmark(node.class),
    })
  }

  const sortSmart = (list: readonly BrainNode[]) =>
    [...list].sort(
      (a, b) =>
        Number(flagged.has(b.id)) - Number(flagged.has(a.id)) ||
        (b.at ?? '').localeCompare(a.at ?? '') ||
        (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0) ||
        a.label.localeCompare(b.label),
    )

  for (const g of GROUPS) {
    const spec = SECTOR_SPECS[g.id]
    const x0 = spec.cx - spec.w / 2
    const x1 = spec.cx + spec.w / 2
    const y0 = spec.cy - spec.h / 2
    const y1 = spec.cy + spec.h / 2
    const groupNodes = byGroup.get(g.id) ?? []
    const bays: SectorSubBay[] = []

    const padOut = 0.022
    const innerX0 = x0 + padOut
    const innerX1 = x1 - padOut
    const innerY0 = y0 + 0.024
    const innerY1 = y1 - padOut
    const bayGap = 0.018

    if (g.id === 'place') {
      // Hierarchical City sub-terraces (e.g. Berlin on left, Vienna on right)
      const cities = groupNodes.filter((n) => n.class === 'city').sort((a, b) => a.label.localeCompare(b.label))
      const rootCityOf = (id: string): string => {
        let cur = id
        for (let step = 0; step < 6; step++) {
          const n = byId.get(cur)
          if (n?.class === 'city') return n.id
          const parent = partOfParent.get(cur)
          if (!parent) break
          cur = parent
        }
        return cities[0]?.id ?? 'other'
      }

      const cityBuckets: { id: string; label: string; nodes: BrainNode[] }[] =
        cities.length > 0
          ? cities.map((c) => ({ id: c.id, label: c.label, nodes: [] }))
          : [{ id: 'places', label: 'Portfolio', nodes: [] }]
      const bucketById = new Map(cityBuckets.map((b) => [b.id, b]))

      for (const n of groupNodes) {
        const cid = rootCityOf(n.id)
        ;(bucketById.get(cid) ?? cityBuckets[0]).nodes.push(n)
      }

      // Weight each city terrace horizontally by node count (min 30% width)
      const totalN = Math.max(1, groupNodes.length)
      const weights = cityBuckets.map((b) => Math.max(0.32, b.nodes.length / totalN))
      const wSum = weights.reduce((s, v) => s + v, 0)
      const availW = innerX1 - innerX0 - bayGap * Math.max(0, cityBuckets.length - 1)
      let cursorX = innerX0

      cityBuckets.forEach((bucket, bi) => {
        const bw = (weights[bi] / wSum) * availW
        const bx0 = cursorX
        const bx1 = cursorX + bw
        cursorX = bx1 + bayGap
        bays.push({ id: `place:${bucket.id}`, label: bucket.label, x0: bx0, y0: innerY0, x1: bx1, y1: innerY1, count: bucket.nodes.length })

        // Arrange cleanly in 3 horizontal architectural tiers inside the city terrace:
        // Tier 0 (top): City beacon
        // Tier 1 (mid): Properties + Buildings
        // Tier 2 (bottom): Units (sorted under their property)
        const tierCities = bucket.nodes.filter((n) => n.class === 'city')
        const tierProps = bucket.nodes.filter((n) => n.class === 'property').sort((a, b) => a.label.localeCompare(b.label))
        const tierBlds = bucket.nodes.filter((n) => n.class === 'building').sort((a, b) => a.label.localeCompare(b.label))
        const tierUnits = bucket.nodes.filter((n) => n.class === 'unit').sort((a, b) => a.label.localeCompare(b.label))
        const tierOther = bucket.nodes.filter((n) => !['city', 'property', 'building', 'unit'].includes(n.class))

        const bH = innerY1 - innerY0
        const putTier = (list: BrainNode[], yFrac0: number, yFrac1: number) => {
          const pts = placeGrid(list, bx0, innerY0 + bH * yFrac0, bx1, innerY0 + bH * yFrac1, {
            padX: 0.036,
            padTop: 0.012,
            padBottom: 0.012,
          })
          for (const item of list) {
            const pt = pts.get(item.id)
            if (pt) putNode(item, 'place', `place:${bucket.id}`, pt)
          }
        }

        if (tierCities.length > 0) putTier(tierCities, 0.16, 0.34)
        if (tierProps.length > 0) putTier(tierProps, 0.36, 0.56)
        if (tierBlds.length > 0) putTier(tierBlds, 0.58, 0.74)
        if (tierUnits.length + tierOther.length > 0) putTier([...tierUnits, ...tierOther], 0.74, 0.96)
      })
    } else if (g.id === 'knowledge') {
      // 4 crisp architectural sub-bays for the 4 kinds of knowledge: Notes, Facts, Past Jobs, Mailbox
      const bayDefs: { id: string; label: string; cls: ClassId }[] = [
        { id: 'knowledge:note', label: 'Team notes', cls: 'note' },
        { id: 'knowledge:fact', label: 'Place facts', cls: 'fact' },
        { id: 'knowledge:history', label: 'Past jobs', cls: 'history' },
        { id: 'knowledge:notice', label: 'Ops mailbox', cls: 'notice' },
      ]
      const buckets = bayDefs.map((d) => ({
        ...d,
        nodes: sortSmart(groupNodes.filter((n) => n.class === d.cls)),
      }))
      const extras = sortSmart(groupNodes.filter((n) => !['note', 'fact', 'history', 'notice'].includes(n.class)))
      if (extras.length > 0) buckets[0].nodes.push(...extras)

      // 2x2 architectural sub-bay layout weighted by real entry density (Place facts is largest!)
      const splitY = innerY0 + (innerY1 - innerY0) * 0.62
      const topLeftW = (innerX1 - innerX0 - bayGap) * 0.34
      const botLeftW = (innerX1 - innerX0 - bayGap) * 0.62
      const rects: [number, number, number, number][] = [
        [innerX0, innerY0, innerX0 + topLeftW, splitY - bayGap * 0.5], // Team notes
        [innerX0 + topLeftW + bayGap, innerY0, innerX1, splitY - bayGap * 0.5], // Place facts (largest!)
        [innerX0, splitY + bayGap * 0.5, innerX0 + botLeftW, innerY1], // Past jobs
        [innerX0 + botLeftW + bayGap, splitY + bayGap * 0.5, innerX1, innerY1], // Ops mailbox
      ]

      buckets.forEach((b, idx) => {
        const [bx0, by0, bx1, by1] = rects[idx]
        bays.push({ id: b.id, label: b.label, x0: bx0, y0: by0, x1: bx1, y1: by1, count: b.nodes.length })
        const pts = placeGrid(b.nodes, bx0, by0, bx1, by1, { padX: 0.028, padTop: 0.056, padBottom: 0.02 })
        for (const item of b.nodes) {
          const pt = pts.get(item.id)
          if (pt) putNode(item, 'knowledge', b.id, pt)
        }
      })
    } else if (g.id === 'actor') {
      // 2 clean architectural sub-bays: Teams & Colleagues (left) | Outside Partners, Owners & Building Mgmt (right)
      const teams = groupNodes.filter((n) => n.class === 'team').sort((a, b) => a.label.localeCompare(b.label))
      const people = groupNodes.filter((n) => n.class === 'person').sort((a, b) => {
        const ta = memberOfTeam.get(a.id) ?? ''
        const tb = memberOfTeam.get(b.id) ?? ''
        return ta.localeCompare(tb) || a.label.localeCompare(b.label)
      })
      const external = sortSmart(groupNodes.filter((n) => n.class !== 'team' && n.class !== 'person'))

      const splitX = innerX0 + (innerX1 - innerX0 - bayGap) * 0.56
      bays.push({ id: 'actor:internal', label: 'Teams & colleagues', x0: innerX0, y0: innerY0, x1: splitX, y1: innerY1, count: teams.length + people.length })
      bays.push({ id: 'actor:external', label: 'Partners & owners', x0: splitX + bayGap, y0: innerY0, x1: innerX1, y1: innerY1, count: external.length })

      const midInternalY = innerY0 + (innerY1 - innerY0) * 0.42
      const teamPts = placeGrid(teams, innerX0, innerY0, splitX, midInternalY, { padX: 0.036, padTop: 0.046, padBottom: 0.014 })
      for (const t of teams) {
        const pt = teamPts.get(t.id)
        if (pt) putNode(t, 'actor', 'actor:internal', pt)
      }
      const pplPts = placeGrid(people, innerX0, midInternalY, splitX, innerY1, { padX: 0.03, padTop: 0.02, padBottom: 0.02 })
      for (const p of people) {
        const pt = pplPts.get(p.id)
        if (pt) putNode(p, 'actor', 'actor:internal', pt)
      }
      const extPts = placeGrid(external, splitX + bayGap, innerY0, innerX1, innerY1, { padX: 0.032, padTop: 0.048, padBottom: 0.02 })
      for (const e of external) {
        const pt = extPts.get(e.id)
        if (pt) putNode(e, 'actor', 'actor:external', pt)
      }
    } else if (g.id === 'equipment') {
      // Highlight faulty / flagged equipment in a dedicated top alert strip above operational gear
      const attention = sortSmart(groupNodes.filter((n) => flagged.has(n.id) || (n.status && n.status !== 'operational')))
      const operational = sortSmart(groupNodes.filter((n) => !attention.includes(n)))

      if (attention.length > 0 && operational.length > 0) {
        const splitY = innerY0 + (innerY1 - innerY0) * 0.34
        bays.push({ id: 'equipment:attention', label: 'Needs attention', x0: innerX0, y0: innerY0, x1: innerX1, y1: splitY - bayGap * 0.4, count: attention.length })
        bays.push({ id: 'equipment:operational', label: 'Operational', x0: innerX0, y0: splitY + bayGap * 0.4, x1: innerX1, y1: innerY1, count: operational.length })

        const attPts = placeGrid(attention, innerX0, innerY0, innerX1, splitY - bayGap * 0.4, { padX: 0.04, padTop: 0.056, padBottom: 0.016 })
        for (const item of attention) {
          const pt = attPts.get(item.id)
          if (pt) putNode(item, 'equipment', 'equipment:attention', pt)
        }
        const opPts = placeGrid(operational, innerX0, splitY + bayGap * 0.4, innerX1, innerY1, { padX: 0.032, padTop: 0.056, padBottom: 0.02 })
        for (const item of operational) {
          const pt = opPts.get(item.id)
          if (pt) putNode(item, 'equipment', 'equipment:operational', pt)
        }
      } else {
        const allEq = [...attention, ...operational]
        bays.push({ id: 'equipment:all', label: 'Unit gear', x0: innerX0, y0: innerY0, x1: innerX1, y1: innerY1, count: allEq.length })
        const pts = placeGrid(allEq, innerX0, innerY0, innerX1, innerY1, { padX: 0.036, padTop: 0.048, padBottom: 0.02 })
        for (const item of allEq) {
          const pt = pts.get(item.id)
          if (pt) putNode(item, 'equipment', 'equipment:all', pt)
        }
      }
    } else if (g.id === 'guidance') {
      // Matched twin bays: Playbook Rules (left) linked cleanly to Executable Workflows (right)
      const rules = sortSmart(groupNodes.filter((n) => n.class === 'rule'))
      const workflows = sortSmart(groupNodes.filter((n) => n.class !== 'rule'))
      // Order workflows to sit adjacent to the rule that runs them
      const workflowRank = new Map<string, number>()
      rules.forEach((r, idx) => {
        const wfId = ruleToWorkflow.get(r.id)
        if (wfId) workflowRank.set(wfId, idx)
      })
      workflows.sort((a, b) => (workflowRank.get(a.id) ?? 999) - (workflowRank.get(b.id) ?? 999) || a.label.localeCompare(b.label))

      const splitX = innerX0 + (innerX1 - innerX0 - bayGap) * 0.56
      bays.push({ id: 'guidance:rules', label: 'Rules', x0: innerX0, y0: innerY0, x1: splitX, y1: innerY1, count: rules.length })
      bays.push({ id: 'guidance:workflows', label: 'Workflows', x0: splitX + bayGap, y0: innerY0, x1: innerX1, y1: innerY1, count: workflows.length })

      const rulePts = placeGrid(rules, innerX0, innerY0, splitX, innerY1, { padX: 0.032, padTop: 0.048, padBottom: 0.02 })
      for (const item of rules) {
        const pt = rulePts.get(item.id)
        if (pt) putNode(item, 'guidance', 'guidance:rules', pt)
      }
      const wfPts = placeGrid(workflows, splitX + bayGap, innerY0, innerX1, innerY1, { padX: 0.032, padTop: 0.048, padBottom: 0.02 })
      for (const item of workflows) {
        const pt = wfPts.get(item.id)
        if (pt) putNode(item, 'guidance', 'guidance:workflows', pt)
      }
    } else {
      // Topics: clean architectural hub matrix ordered by knowledge richness
      const sortedTopics = [...groupNodes].sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0) || a.label.localeCompare(b.label))
      bays.push({ id: 'topic:matrix', label: 'Active subjects', x0: innerX0, y0: innerY0, x1: innerX1, y1: innerY1, count: sortedTopics.length })
      const pts = placeGrid(sortedTopics, innerX0, innerY0, innerX1, innerY1, { maxCols: 4, padX: 0.052, padTop: 0.056, padBottom: 0.032 })
      for (const item of sortedTopics) {
        const pt = pts.get(item.id)
        if (pt) putNode(item, 'topic', 'topic:matrix', pt)
      }
    }

    const alertCount = groupNodes.filter((n) => flagged.has(n.id)).length
    const aiReadableCount = groupNodes.filter((n) => !n.staffOnly).length

    sectors.push({
      id: g.id,
      code: spec.code,
      label: g.label,
      tagline: spec.tagline,
      shape: g.shape,
      cx: spec.cx,
      cy: spec.cy,
      w: spec.w,
      h: spec.h,
      x0,
      y0,
      x1,
      y1,
      port: spec.port,
      headerAnchor: spec.headerAnchor,
      bays,
      nodeIds: groupNodes.map((n) => n.id),
      total: groupNodes.length,
      aiReadableCount,
      alertCount,
    })
  }

  return {
    core: BRAIN_CORE_BOARD,
    sectors,
    sectorById: new Map(sectors.map((s) => [s.id, s])),
    placed,
    buses: buildSectorBuses(),
    structuralEdges,
    conflictEdges,
    neighbors,
    degree,
  }
}

/** Starter prompts generated dynamically from the live Brain for the central Helios Orb Q&A drawer. */
export function brainStarterPrompts(brain: Brain): string[] {
  const prompts: string[] = []
  if (brain.findings.length > 0) {
    prompts.push('What needs checking right now?')
  }
  const firstUnit = brain.nodes.find((n) => n.class === 'unit')
  if (firstUnit) {
    prompts.push(`What does the AI know about ${firstUnit.label}?`)
  }
  const hasFault = brain.nodes.some((n) => n.class === 'equipment' && n.status && n.status !== 'operational')
  if (hasFault) {
    prompts.push('Which equipment is out of order?')
  }
  prompts.push('Who is on call right now?')
  prompts.push('Show heating & boiler knowledge')
  return prompts.slice(0, 4)
}

/**
 * Answers natural-language questions against the live company Brain graph,
 * returning both a plain-English AI summary and the exact node IDs to illuminate
 * across the 6 3D architectural sectors.
 */
export function answerBrainQuestion(queryRaw: string, brain: Brain): BrainAnswer {
  const q = queryRaw.trim().toLowerCase()
  const byId = new Map(brain.nodes.map((n) => [n.id, n]))
  const flagged = new Set(brain.findings.flatMap((f) => f.nodeIds))

  if (!q) {
    return {
      text: `Holding ${brain.nodes.length} knowledge entries across 6 sectors (${brain.findings.length} needing checking). Ask about any unit, topic, rule, or conflict.`,
      nodeIds: [],
      jumps: [],
    }
  }

  // 1. Conflicts / findings / double bookings
  if (q.includes('check') || q.includes('conflict') || q.includes('disagree') || q.includes('double') || q.includes('issue') || q.includes('problem') || q.includes('stale')) {
    if (brain.findings.length === 0) {
      return { text: 'All sources agree right now — nothing is flagged for checking.', nodeIds: [], jumps: [] }
    }
    const ids = new Set<string>()
    const jumps: BrainAnswer['jumps'] = []
    const lines = brain.findings.slice(0, 6).map((f) => {
      ids.add(f.placeId)
      for (const nid of f.nodeIds) ids.add(nid)
      const place = byId.get(f.placeId)
      if (place && !jumps.some((j) => j.id === place.id)) {
        jumps.push({ id: place.id, label: place.label, group: groupOf(place.class), badge: 'Check' })
      }
      return `• ${f.title} — ${f.why}`
    })
    return {
      text: `${brain.findings.length} item${brain.findings.length === 1 ? '' : 's'} flagged by automatic source checks:\n${lines.join('\n')}`,
      nodeIds: [...ids],
      jumps: jumps.slice(0, 5),
    }
  }

  // 2. Broken / out-of-order equipment
  if (q.includes('out of order') || q.includes('broken') || q.includes('equipment') || q.includes('appliance') || q.includes('not working')) {
    const broken = brain.nodes.filter((n) => n.class === 'equipment' && (flagged.has(n.id) || (n.status && n.status !== 'operational')))
    if (broken.length === 0) {
      const allEq = brain.nodes.filter((n) => n.class === 'equipment')
      return {
        text: `All ${allEq.length} tracked equipment items are marked operational right now.`,
        nodeIds: allEq.map((e) => e.id),
        jumps: allEq.slice(0, 4).map((e) => ({ id: e.id, label: e.label, group: 'equipment' })),
      }
    }
    const ids = new Set<string>(broken.map((b) => b.id))
    for (const edge of brain.edges) {
      if (ids.has(edge.to) && edge.rel === 'has') ids.add(edge.from)
    }
    const lines = broken.map((b) => `• ${b.label} (${b.status?.replaceAll('_', ' ') ?? 'check'}): ${b.text || 'See entry.'}`)
    return {
      text: `${broken.length} equipment item${broken.length === 1 ? '' : 's'} need attention:\n${lines.join('\n')}`,
      nodeIds: [...ids],
      jumps: broken.slice(0, 5).map((b) => ({ id: b.id, label: b.label, group: 'equipment', badge: 'Fault' })),
    }
  }

  // 3. On call / people / teams
  if (q.includes('on call') || q.includes('who works') || q.includes('weekend') || q.includes('colleague')) {
    const onCall = brain.nodes.filter((n) => n.class === 'person' && /on call/i.test(n.text) && !/on call[^.]*:/i.test(n.text))
    const pool = onCall.length > 0 ? onCall : brain.nodes.filter((n) => n.class === 'team')
    const ids = new Set(pool.map((n) => n.id))
    for (const edge of brain.edges) {
      if (ids.has(edge.from) && edge.rel === 'member_of') ids.add(edge.to)
    }
    const lines = pool.slice(0, 6).map((p) => `• ${p.label} — ${p.text || CLASSES[p.class].label}`)
    return {
      text: `${onCall.length > 0 ? 'On-call colleagues' : 'Active teams'} in the brain:\n${lines.join('\n')}`,
      nodeIds: [...ids],
      jumps: pool.slice(0, 5).map((p) => ({ id: p.id, label: p.label, group: 'actor' })),
    }
  }

  // 4. Match a specific Place + optional Topic -> build the exact AI Context Brief!
  const places = brain.nodes.filter((n) => isA(n.class, 'place')).sort((a, b) => b.label.length - a.label.length)
  const matchedPlace = places.find((p) => q.includes(p.label.toLowerCase()))
  const matchedTopic = (Object.keys(TOPICS) as TopicId[]).find((tid) => {
    const def = TOPICS[tid]
    if (q.includes(def.label.toLowerCase()) || q.includes(tid)) return true
    return def.words.some((w) => {
      const stem = w.replace(/\*$/, '').toLowerCase()
      return stem.length >= 3 && q.includes(stem)
    })
  })

  if (matchedPlace) {
    const brief = briefFor(brain, { placeId: matchedPlace.id, topic: matchedTopic ?? null, limit: 8 })
    if (brief) {
      const ids = new Set<string>([matchedPlace.id])
      for (const l of brief.layers) ids.add(l.id)
      for (const n of brief.notices) ids.add(n.id)
      for (const f of brief.facts) ids.add(f.id)
      for (const g of brief.guidance) ids.add(g.id)
      for (const w of brief.who) ids.add(w.id)
      for (const fw of brief.watchOut) for (const nid of fw.nodeIds) ids.add(nid)
      if (matchedTopic) ids.add(`topic:${matchedTopic}`)

      const parts: string[] = [
        `AI context brief for ${brief.place.label}${matchedTopic ? ` (${TOPICS[matchedTopic].label})` : ''}: ${brief.facts.length} facts, ${brief.notices.length} mailbox notices, ${brief.who.length} actors${brief.watchOut.length ? `, ${brief.watchOut.length} alerts` : ''}.`,
      ]
      if (brief.watchOut.length > 0) parts.push(`Check first: ${brief.watchOut.map((w) => w.title).join('; ')}.`)
      for (const f of [...brief.notices.slice(0, 2), ...brief.facts.slice(0, 4)]) {
        parts.push(`• ${f.label}: ${f.text.slice(0, 120)}${f.text.length > 120 ? '…' : ''}`)
      }
      const jumps: BrainAnswer['jumps'] = [
        { id: matchedPlace.id, label: matchedPlace.label, group: 'place', badge: 'Brief' },
        ...brief.facts.slice(0, 3).map((f) => ({ id: f.id, label: f.label, group: groupOf(f.class) })),
      ]
      return { text: parts.join('\n'), nodeIds: [...ids], jumps }
    }
  }

  // 5. General semantic + topic + keyword match across all 6 sectors
  const words = q.split(/[^a-z0-9äöüß]+/i).filter((w) => w.length >= 3 && !['what', 'does', 'know', 'about', 'show', 'with', 'from', 'that', 'this', 'have', 'the', 'and', 'for'].includes(w))
  const scored: { node: BrainNode; score: number }[] = []

  for (const node of brain.nodes) {
    let score = 0
    const lowLabel = node.label.toLowerCase()
    const lowText = node.text.toLowerCase()
    if (matchedTopic && (node.id === `topic:${matchedTopic}` || node.topics.includes(matchedTopic))) score += 5
    for (const w of words) {
      if (lowLabel.includes(w)) score += 6
      else if (lowText.includes(w)) score += 2
    }
    if (score > 0) {
      if (flagged.has(node.id)) score += 1
      if (!node.staffOnly) score += 0.5
      scored.push({ node, score })
    }
  }

  scored.sort((a, b) => b.score - a.score || a.node.label.localeCompare(b.node.label))

  if (scored.length > 0) {
    const top = scored.slice(0, 14).map((s) => s.node)
    const ids = new Set(top.map((n) => n.id))
    if (matchedTopic) ids.add(`topic:${matchedTopic}`)
    const lines = top.slice(0, 5).map((n) => `• ${n.label} (${CLASSES[n.class].label})${n.text ? ` — ${n.text.slice(0, 96)}${n.text.length > 96 ? '…' : ''}` : ''}`)
    return {
      text: `Found ${scored.length} connected entr${scored.length === 1 ? 'y' : 'ies'} across the brain:\n${lines.join('\n')}`,
      nodeIds: [...ids],
      jumps: top.slice(0, 5).map((n) => ({ id: n.id, label: n.label, group: groupOf(n.class), badge: flagged.has(n.id) ? 'Check' : undefined })),
    }
  }

  return {
    text: `No direct match for “${queryRaw.trim()}”. Try a place (like Lindenhof or Kanalblick), a topic (heating, internet, getting in), or ask “What needs checking right now?”.`,
    nodeIds: [],
    jumps: [],
  }
}

/** Filters entries inside one logical sector by optional sub-class, search text, and AI-only flag. */
export function filterSectorEntries(
  brain: Brain,
  groupId: GroupId,
  opts: { cls?: ClassId | 'all'; query?: string; aiOnly?: boolean; alertsOnly?: boolean } = {},
): BrainNode[] {
  const flagged = new Set(brain.findings.flatMap((f) => f.nodeIds))
  const q = (opts.query ?? '').trim().toLowerCase()
  return brain.nodes
    .filter((n) => {
      if (groupOf(n.class) !== groupId) return false
      if (opts.cls && opts.cls !== 'all' && n.class !== opts.cls) return false
      if (opts.aiOnly && n.staffOnly) return false
      if (opts.alertsOnly && !flagged.has(n.id)) return false
      if (q && !n.label.toLowerCase().includes(q) && !n.text.toLowerCase().includes(q)) return false
      return true
    })
    .sort(
      (a, b) =>
        Number(flagged.has(b.id)) - Number(flagged.has(a.id)) ||
        (b.at ?? '').localeCompare(a.at ?? '') ||
        a.label.localeCompare(b.label),
    )
}
