// What the Brain view decides, as plain functions: how the classes are
// grouped and drawn, which nodes stay lit around a selection, which places can
// be picked, and where each node sits. No React.
import { CLASSES, RELATIONS, TOPICS, TOPIC_IDS, briefFor, isInferred, rootOf, type Brain, type BrainNode, type ClassId, type RelationId, type TeamKind, type TopicId } from '../../../../domain/playbook'

/** The legend: one group per top class of the ontology, in a fixed order (colour follows the group, never a rank). */
export const GROUPS = [
  { id: 'place', label: 'Places', shape: 'circle' },
  { id: 'knowledge', label: 'Knowledge', shape: 'square' },
  { id: 'actor', label: 'People and teams', shape: 'triangle' },
  { id: 'topic', label: 'Topics', shape: 'ring' },
  { id: 'equipment', label: 'Equipment', shape: 'diamond' },
  { id: 'guidance', label: 'Rules and workflows', shape: 'hexagon' },
] as const

export type GroupId = (typeof GROUPS)[number]['id']
export type Shape = (typeof GROUPS)[number]['shape']

export const groupOf = (cls: ClassId): GroupId => rootOf(cls) as GroupId

const RADIUS: Partial<Record<ClassId, number>> = { city: 15, property: 12, building: 9, unit: 10, topic: 9, team: 8, rule: 7, workflow: 7 }
export const radiusOf = (cls: ClassId) => RADIUS[cls] ?? 5
/** Places and topics are the landmarks: always named on the graph. Everything else is named when pointed at, or when few nodes are lit. */
export const isLandmark = (cls: ClassId) => groupOf(cls) === 'place' || cls === 'topic'

/** The nodes of the groups that are switched on, and the links between them. */
export function visible(brain: Brain, hidden: ReadonlySet<GroupId>): Pick<Brain, 'nodes' | 'edges'> {
  const nodes = brain.nodes.filter((n) => !hidden.has(groupOf(n.class)))
  const ids = new Set(nodes.map((n) => n.id))
  return { nodes, edges: brain.edges.filter((e) => ids.has(e.from) && ids.has(e.to)) }
}

/**
 * The nodes that stay lit around a selection. A place lights up its brief:
 * its layers, everything known about them and who acts there. Anything else
 * lights up what it is directly linked to. Null: nothing selected, all lit.
 */
export function litAround(brain: Brain, selectedId: string | null, topic: TopicId | null = null): Set<string> | null {
  if (!selectedId || !brain.nodes.some((n) => n.id === selectedId)) return null
  const lit = new Set([selectedId])
  const brief = briefFor(brain, { placeId: selectedId, topic, limit: Infinity })
  if (brief) {
    for (const list of [brief.layers, brief.notices, brief.facts, brief.guidance, brief.who]) for (const item of list) lit.add(item.id)
    for (const finding of brief.watchOut) for (const id of finding.nodeIds) lit.add(id)
    if (topic) lit.add(`topic:${topic}`)
    return lit
  }
  for (const edge of brain.edges) {
    if (edge.from === selectedId) lit.add(edge.to)
    if (edge.to === selectedId) lit.add(edge.from)
  }
  return lit
}

/** The places to pick from, as the tree reads: city, its properties, their buildings, their units. */
export function placeOptions(brain: Brain): { value: string; label: string }[] {
  const children = new Map<string, BrainNode[]>()
  const byId = new Map(brain.nodes.map((n) => [n.id, n]))
  for (const edge of brain.edges) {
    if (edge.rel !== 'part_of') continue
    const child = byId.get(edge.from)
    if (child) children.set(edge.to, [...(children.get(edge.to) ?? []), child])
  }
  const options: { value: string; label: string }[] = []
  const walk = (node: BrainNode, depth: number) => {
    options.push({ value: node.id, label: `${' '.repeat(depth)}${node.label}` })
    for (const child of [...(children.get(node.id) ?? [])].sort((a, b) => a.label.localeCompare(b.label))) walk(child, depth + 1)
  }
  for (const city of brain.nodes.filter((n) => n.class === 'city').sort((a, b) => a.label.localeCompare(b.label))) walk(city, 0)
  return options
}

/** A node's links, grouped the way the panel lists them: "is about → Lindenhof Loft 31". */
export function linksOf(brain: Brain, id: string): { rel: string; outgoing: boolean; nodes: BrainNode[] }[] {
  const byId = new Map(brain.nodes.map((n) => [n.id, n]))
  const groups = new Map<string, { rel: string; outgoing: boolean; nodes: BrainNode[] }>()
  for (const edge of brain.edges) {
    const outgoing = edge.from === id
    if (!outgoing && edge.to !== id) continue
    const other = byId.get(outgoing ? edge.to : edge.from)
    if (!other) continue
    const key = `${edge.rel}|${outgoing}`
    const group = groups.get(key) ?? { rel: edge.rel, outgoing, nodes: [] }
    group.nodes.push(other)
    groups.set(key, group)
  }
  return [...groups.values()]
}

/**
 * Whether the brain can be built from the table reads, and what to tell the
 * colleague if not. Before the first build every table must have answered.
 * After it a reload (the tab came back, the connection came back) keeps the
 * brain on screen. A failed read gives no brain at all: half the knowledge
 * shown as "nothing to check" would be worse than an error.
 */
export function readsState(reads: readonly { table: string; loading: boolean; error: string | null }[], builtBefore: boolean): { ready: boolean; error: string | null } {
  const failed = reads.find((r) => r.error)
  if (failed) return { ready: false, error: `${failed.table}: ${failed.error}` }
  return { ready: builtBefore || reads.every((r) => !r.loading), error: null }
}

export type OntologyClass = { id: ClassId; label: string; /** 0: the group itself, 1: a kind of it. */ depth: number; count: number }
export type Ontology = {
  groups: { id: GroupId; label: string; shape: Shape; classes: OntologyClass[] }[]
  relations: { id: RelationId; label: string; from: ClassId[]; to: ClassId[]; inferred: boolean; count: number }[]
  topics: { id: TopicId; label: string; words: string[]; teams: TeamKind[]; count: number }[]
}

/**
 * The ontology as the Ontology view lists it, with how much of each the brain
 * holds: entries per class (a group counts all its kinds), links per kind of
 * link, entries per topic.
 */
export function ontologyOf(brain: Brain): Ontology {
  const perClass = new Map<ClassId, number>()
  for (const node of brain.nodes) perClass.set(node.class, (perClass.get(node.class) ?? 0) + 1)
  const perRelation = new Map<string, number>()
  const perTopic = new Map<string, number>()
  for (const edge of brain.edges) {
    perRelation.set(edge.rel, (perRelation.get(edge.rel) ?? 0) + 1)
    if (edge.rel === 'on_topic') perTopic.set(edge.to, (perTopic.get(edge.to) ?? 0) + 1)
  }
  const classIds = Object.keys(CLASSES) as ClassId[]
  return {
    groups: GROUPS.map((group) => {
      const kinds = classIds.filter((id) => id !== group.id && rootOf(id) === group.id)
      const own = perClass.get(group.id) ?? 0
      const total = own + kinds.reduce((n, id) => n + (perClass.get(id) ?? 0), 0)
      return {
        ...group,
        classes: [
          { id: group.id, label: CLASSES[group.id].label, depth: 0, count: total },
          ...kinds.map((id) => ({ id, label: CLASSES[id].label, depth: 1, count: perClass.get(id) ?? 0 })),
        ],
      }
    }),
    relations: (Object.keys(RELATIONS) as RelationId[]).map((id) => ({
      id,
      label: RELATIONS[id].label,
      from: [...RELATIONS[id].from],
      to: [...RELATIONS[id].to],
      inferred: isInferred(id),
      count: perRelation.get(id) ?? 0,
    })),
    topics: TOPIC_IDS.map((id) => ({ id, label: TOPICS[id].label, words: [...TOPICS[id].words], teams: [...TOPICS[id].teams], count: perTopic.get(`topic:${id}`) ?? 0 })),
  }
}

export type Point = { x: number; y: number }
export type Box = { x: number; y: number; w: number; h: number }

/** The box around some nodes, with room for their names. Null when none of them has a position. */
export function boxAround(ids: Iterable<string>, positions: ReadonlyMap<string, Point>, pad = 60): Box | null {
  const points = [...ids].map((id) => positions.get(id)).filter((p): p is Point => Boolean(p))
  if (points.length === 0) return null
  const xs = points.map((p) => p.x)
  const ys = points.map((p) => p.y)
  const x = Math.min(...xs) - pad
  const y = Math.min(...ys) - pad
  return { x, y, w: Math.max(...xs) + pad - x, h: Math.max(...ys) + pad - y }
}

/**
 * How to look at the whole picture so that `focus` fills it: the zoom, and
 * how far to shift. Never zooms out below the whole picture, and not in so
 * far that a single node fills the screen.
 */
export function viewFitting(whole: Box, focus: Box | null, maxZoom = 2.2): { x: number; y: number; k: number } {
  if (!focus) return { x: 0, y: 0, k: 1 }
  const k = Math.min(maxZoom, Math.max(1, Math.min(whole.w / focus.w, whole.h / focus.h)))
  const shift = (wholeStart: number, wholeSize: number, focusStart: number, focusSize: number) => -k * (focusStart + focusSize / 2 - (wholeStart + wholeSize / 2))
  return { x: shift(whole.x, whole.w, focus.x, focus.w), y: shift(whole.y, whole.h, focus.y, focus.h), k }
}

/** How strongly a link pulls its ends together, and how long it wants to be. Topic links are loose, or every topic would pull the graph into a ball. */
const SPRING: Record<string, { strength: number; length: number }> = {
  part_of: { strength: 0.5, length: 95 },
  has: { strength: 0.5, length: 38 },
  about: { strength: 0.45, length: 48 },
  owns: { strength: 0.2, length: 80 },
  manages: { strength: 0.2, length: 80 },
  member_of: { strength: 0.4, length: 40 },
  serves: { strength: 0.08, length: 170 },
  on_topic: { strength: 0.012, length: 190 },
  handles: { strength: 0.02, length: 150 },
}
const DEFAULT_SPRING = { strength: 0.15, length: 70 }
const REPEL = 9000
const REPEL_RANGE = 260
const GRAVITY = 0.03

/**
 * Where each node sits: a force layout (nodes push each other apart, links
 * pull their ends together). The same graph always gives the same picture:
 * the start is a fixed spiral, there is no randomness.
 */
export function layoutBrain(nodes: readonly { id: string }[], edges: readonly { from: string; to: string; rel: string }[], iterations = 260): Map<string, Point> {
  const n = nodes.length
  const x = new Float64Array(n)
  const y = new Float64Array(n)
  const index = new Map(nodes.map((node, i) => [node.id, i]))
  for (let i = 0; i < n; i++) {
    // A sunflower spiral: every node starts at its own spot, so no two coincide.
    const r = 26 * Math.sqrt(i + 0.5)
    const a = i * 2.399963
    x[i] = r * Math.cos(a)
    y[i] = r * Math.sin(a)
  }
  const springs = edges.flatMap((e) => {
    const a = index.get(e.from)
    const b = index.get(e.to)
    return a === undefined || b === undefined || a === b ? [] : [{ a, b, ...(SPRING[e.rel] ?? DEFAULT_SPRING) }]
  })
  const dx = new Float64Array(n)
  const dy = new Float64Array(n)
  for (let step = 0; step < iterations; step++) {
    const heat = 1 - step / iterations
    dx.fill(0)
    dy.fill(0)
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const ex = x[i] - x[j]
        const ey = y[i] - y[j]
        const d2 = Math.max(ex * ex + ey * ey, 1)
        // Nodes only push the ones near them; far apart they leave each other alone, which keeps the picture compact.
        if (d2 > REPEL_RANGE * REPEL_RANGE) continue
        const push = REPEL / (d2 * Math.sqrt(d2))
        dx[i] += ex * push
        dy[i] += ey * push
        dx[j] -= ex * push
        dy[j] -= ey * push
      }
      // A weak pull to the middle keeps unlinked nodes from drifting off.
      // Stronger up and down than sideways: the picture comes out wider than tall, like the screen.
      dx[i] -= x[i] * GRAVITY
      dy[i] -= y[i] * GRAVITY * 2
    }
    for (const s of springs) {
      const ex = x[s.b] - x[s.a]
      const ey = y[s.b] - y[s.a]
      const d = Math.max(Math.hypot(ex, ey), 0.01)
      const pull = ((d - s.length) / d) * s.strength
      dx[s.a] += ex * pull
      dy[s.a] += ey * pull
      dx[s.b] -= ex * pull
      dy[s.b] -= ey * pull
    }
    const limit = 2 + 28 * heat
    for (let i = 0; i < n; i++) {
      const move = Math.hypot(dx[i], dy[i])
      const scale = move > limit ? limit / move : 1
      x[i] += dx[i] * scale
      y[i] += dy[i] * scale
    }
  }
  return new Map(nodes.map((node, i) => [node.id, { x: Math.round(x[i]), y: Math.round(y[i]) }]))
}
