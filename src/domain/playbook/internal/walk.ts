// Walking the brain: a node's links by kind, a place's layers, where a piece of knowledge applies.
import { isA, type RelationId } from './ontology.ts'
import type { BrainEdge, BrainNode } from './model.ts'

export type Walk = {
  node(id: string): BrainNode | undefined
  /** The nodes `id` points at with links of this kind. */
  out(id: string, rel: RelationId): BrainNode[]
  /** The nodes that point at `id` with links of this kind. */
  into(id: string, rel: RelationId): BrainNode[]
  /** A place and the layers above it, most specific first: unit, building, property, city. */
  lineage(placeId: string): BrainNode[]
  /** The places a node says something about: what it is about, or for equipment the unit that has it. */
  placesOf(id: string): BrainNode[]
}

export function walk(graph: { nodes: Iterable<BrainNode>; edges: BrainEdge[] }): Walk {
  const byId = new Map<string, BrainNode>()
  for (const node of graph.nodes) byId.set(node.id, node)
  const outs = new Map<string, BrainNode[]>()
  const ins = new Map<string, BrainNode[]>()
  const push = (map: Map<string, BrainNode[]>, key: string, node: BrainNode | undefined) => {
    if (!node) return
    const list = map.get(key)
    if (list) list.push(node)
    else map.set(key, [node])
  }
  for (const edge of graph.edges) {
    push(outs, `${edge.from}|${edge.rel}`, byId.get(edge.to))
    push(ins, `${edge.to}|${edge.rel}`, byId.get(edge.from))
  }
  const out = (id: string, rel: RelationId) => outs.get(`${id}|${rel}`) ?? []
  const into = (id: string, rel: RelationId) => ins.get(`${id}|${rel}`) ?? []

  function lineage(placeId: string): BrainNode[] {
    const chain: BrainNode[] = []
    let at = byId.get(placeId)
    while (at && isA(at.class, 'place') && !chain.includes(at)) {
      chain.push(at)
      at = out(at.id, 'part_of')[0]
    }
    return chain
  }

  function placesOf(id: string): BrainNode[] {
    const places: BrainNode[] = []
    for (const target of out(id, 'about')) {
      if (isA(target.class, 'place')) places.push(target)
      else places.push(...into(target.id, 'has'))
    }
    places.push(...into(id, 'has'))
    return [...new Set(places)]
  }

  return { node: (id) => byId.get(id), out, into, lineage, placesOf }
}
