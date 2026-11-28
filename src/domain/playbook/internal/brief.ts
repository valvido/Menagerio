// The brief: what the brain knows that matters for a decision at one place,
// optionally on one topic. It walks the graph from the place: up its layers
// (a unit inherits what is known about its building, property and city), to
// everything said about them, to the people who act there.
import type { Brain, BrainNode, Finding } from './model.ts'
import { isA, type ClassId, type TopicId } from './ontology.ts'
import { walk } from './walk.ts'

export type BriefFact = {
  id: string
  class: ClassId
  label: string
  text: string
  at: string | null
  /** The layer it comes from: the unit itself, or one it inherits from. */
  from: { id: string; class: ClassId; label: string }
  status?: string
  /** A finding says to check this entry before relying on it. */
  needsChecking: boolean
}

export type BriefActor = {
  id: string
  class: ClassId
  label: string
  text: string
  /** Why they matter here. */
  role: 'handles this' | 'on call' | 'outside company' | 'owner' | 'building management'
}

export type Brief = {
  place: { id: string; label: string }
  /** The place and the layers above it, most specific first. */
  layers: { id: string; class: ClassId; label: string }[]
  topic: TopicId | null
  /** Findings at this place: check these first. */
  watchOut: Finding[]
  /** From the mailbox, newest first: what was announced for this place. */
  notices: BriefFact[]
  /** Equipment, place facts, knowledge entries and past jobs, the most specific and newest first. */
  facts: BriefFact[]
  /** Active rules and workflows on the topic. Empty without a topic. */
  guidance: { id: string; class: ClassId; label: string; text: string }[]
  who: BriefActor[]
}

const DEFAULT_LIMIT = 14
/** "On call Sat and Sun" is on call; "On call this weekend: Sophie" names somebody else. */
const isOnCall = (availability: string) => /on call/i.test(availability) && !/on call[^.]*:/i.test(availability)
/** Equipment that works and says nothing is not worth a line in the brief. */
const worthSaying = (node: BrainNode) => node.class !== 'equipment' || node.status !== 'operational' || node.text.length > 0

/**
 * What matters for a decision at `placeId`. With a `topic` only what is on
 * that topic; without, everything known about the place. For the agent
 * (`reader: 'agent'`) without the knowledge entries that are not published or
 * not marked AI eligible. Null when the brain has no such place.
 */
export function briefFor(brain: Brain, query: { placeId: string; topic?: TopicId | null; limit?: number; /** 'agent': leave out entries only colleagues may rely on. */ reader?: 'staff' | 'agent' }): Brief | null {
  const at = walk(brain)
  const place = at.node(query.placeId)
  if (!place || !isA(place.class, 'place')) return null
  const topic = query.topic ?? null
  const layers = at.lineage(place.id)
  const depth = new Map(layers.map((layer, i) => [layer.id, i]))
  const flagged = new Set(brain.findings.flatMap((f) => f.nodeIds))
  const onTopic = (node: { topics: TopicId[] }) => !topic || node.topics.includes(topic)

  const seen = new Set<string>()
  const said: { node: BrainNode; layer: BrainNode }[] = []
  for (const layer of layers) {
    const equipment = at.out(layer.id, 'has')
    const about = [...at.into(layer.id, 'about'), ...equipment, ...equipment.flatMap((e) => at.into(e.id, 'about'))]
    for (const node of about) {
      if (seen.has(node.id)) continue
      seen.add(node.id)
      said.push({ node, layer })
    }
  }
  const fact = ({ node, layer }: (typeof said)[number]): BriefFact => ({
    id: node.id,
    class: node.class,
    label: node.label,
    text: node.text,
    at: node.at,
    from: { id: layer.id, class: layer.class, label: layer.label },
    ...(node.status ? { status: node.status } : {}),
    needsChecking: flagged.has(node.id),
  })
  // Most specific layer first, then what a finding flags, then the newest.
  const order = (a: (typeof said)[number], b: (typeof said)[number]) =>
    depth.get(a.layer.id)! - depth.get(b.layer.id)! ||
    Number(flagged.has(b.node.id)) - Number(flagged.has(a.node.id)) ||
    (b.node.at ?? '').localeCompare(a.node.at ?? '') ||
    a.node.label.localeCompare(b.node.label)

  const relevant = said.filter((s) => onTopic(s.node) && worthSaying(s.node) && !(query.reader === 'agent' && s.node.staffOnly))
  const layerIds = new Set(layers.map((l) => l.id))

  // --- Who acts here ---------------------------------------------------------
  const city = layers.find((l) => l.class === 'city')
  const servesHere = (node: BrainNode) => {
    const cities = at.out(node.id, 'serves')
    return cities.length === 0 || cities.some((c) => c.id === city?.id)
  }
  const who = new Map<string, BriefActor>()
  const actor = (node: BrainNode, role: BriefActor['role']) => {
    if (!who.has(node.id)) who.set(node.id, { id: node.id, class: node.class, label: node.label, text: node.text, role })
  }
  const teams = (topic ? at.into(`topic:${topic}`, 'handles') : brain.nodes.filter((n) => n.class === 'team')).filter(servesHere)
  for (const team of teams) actor(team, 'handles this')
  for (const team of teams) {
    for (const member of at.into(team.id, 'member_of')) if (isOnCall(member.text)) actor(member, 'on call')
  }
  if (topic) {
    for (const company of brain.nodes) if (company.class === 'partner' && company.topics.includes(topic) && servesHere(company)) actor(company, 'outside company')
  }
  for (const layer of layers) {
    for (const owner of at.into(layer.id, 'owns')) actor(owner, 'owner')
    for (const management of at.into(layer.id, 'manages')) actor(management, 'building management')
  }

  return {
    place: { id: place.id, label: place.label },
    layers: layers.map(({ id, class: cls, label }) => ({ id, class: cls, label })),
    topic,
    // A finding marked staff-only (e.g. a double booking naming other guests) or resting on a staff-only entry never reaches the agent.
    watchOut: brain.findings.filter((f) => layerIds.has(f.placeId) && (!topic || f.topic === topic) && !(query.reader === 'agent' && (f.staffOnly || f.nodeIds.some((id) => at.node(id)?.staffOnly)))),
    notices: relevant
      .filter((s) => s.node.class === 'notice')
      .sort((a, b) => (b.node.at ?? '').localeCompare(a.node.at ?? ''))
      .map(fact),
    facts: relevant
      .filter((s) => s.node.class !== 'notice')
      .sort(order)
      .slice(0, query.limit ?? DEFAULT_LIMIT)
      .map(fact),
    guidance: topic
      ? brain.nodes
          .filter((n) => isA(n.class, 'guidance') && n.topics.includes(topic) && (n.status === 'active' || n.status === 'published'))
          .map(({ id, class: cls, label, text }) => ({ id, class: cls, label, text }))
      : [],
    who: [...who.values()],
  }
}
