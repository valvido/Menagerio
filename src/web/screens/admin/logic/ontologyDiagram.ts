// Pure visual blueprint model for the Playbook Ontology view: collapses the
// 20 classes and 15 relations into 6 clear pillars on a zero-crossing diagram,
// with plain-English stories, self-check highlights and scannable topic cards.
import { CLASSES, type Brain, type ClassId, type RelationId, type TeamKind, type TopicId } from '../../../../domain/playbook'
import { groupOf, ontologyOf, type GroupId, type Ontology, type OntologyClass, type Shape } from './brain'

export type OntologyPillar = {
  id: GroupId
  label: string
  tagline: string
  shape: Shape
  /** Position on the 820 x 460 interactive constellation diagram. */
  x: number
  y: number
  total: number
  classes: OntologyClass[]
}

export type SchemaRelationDetail = {
  id: RelationId
  label: string
  fromLabels: string[]
  toLabels: string[]
  fromClasses: ClassId[]
  toClasses: ClassId[]
  inferred: boolean
  count: number
}

/**
 * One clean visual connection between two pillars (or a self-loop on one pillar),
 * collapsing parallel underlying class-level links into a single readable arc.
 */
export type SchemaArc = {
  key: string
  from: GroupId
  to: GroupId
  selfLoop: boolean
  inferred: boolean
  /** Short verb summary shown directly on the diagram arc when active. */
  summary: string
  count: number
  relations: SchemaRelationDetail[]
}

export type TopicSummary = {
  id: TopicId
  label: string
  count: number
  /** Share of the busiest topic (0..1) for the activity bar. */
  ratio: number
  teams: TeamKind[]
  /** Clean preview cues (no trailing regex asterisks) for scannable cards. */
  previewWords: string[]
  allWords: string[]
  extraWordCount: number
}

export type OntologyBlueprint = {
  classCount: number
  relationCount: number
  topicCount: number
  entryCount: number
  linkCount: number
  findingCount: number
  inferredLinkCount: number
  pillars: OntologyPillar[]
  arcs: SchemaArc[]
  inferredRelations: SchemaRelationDetail[]
  topics: TopicSummary[]
}

export const BLUEPRINT_BOX = { width: 880, height: 470 } as const

/**
 * Planar zero-crossing layout for the 6 top ontology pillars, with Knowledge at
 * the centre because it connects places, equipment, people and topics.
 */
const PILLAR_META: Record<GroupId, { tagline: string; x: number; y: number }> = {
  place: { tagline: 'Cities, properties, buildings and units', x: 150, y: 112 },
  knowledge: { tagline: 'Facts, team notes, past jobs and emails', x: 432, y: 184 },
  actor: { tagline: 'Teams, colleagues, partners and owners', x: 728, y: 118 },
  equipment: { tagline: 'Boilers, smart locks, routers and appliances', x: 146, y: 350 },
  topic: { tagline: 'Operational subjects a guest issue touches', x: 446, y: 374 },
  guidance: { tagline: 'Playbook rules and step workflows', x: 740, y: 350 },
}

const cleanWord = (word: string) => word.replace(/\*$/, '')

/** Builds the simplified interactive Ontology blueprint from a live Brain. */
export function buildOntologyBlueprint(brain: Brain): OntologyBlueprint {
  const raw: Ontology = ontologyOf(brain)

  const pillars: OntologyPillar[] = raw.groups.map((group) => ({
    id: group.id,
    label: group.label,
    tagline: PILLAR_META[group.id].tagline,
    shape: group.shape,
    x: PILLAR_META[group.id].x,
    y: PILLAR_META[group.id].y,
    total: group.classes[0]?.count ?? 0,
    classes: group.classes,
  }))

  // Aggregate underlying relations onto pillar-to-pillar arcs.
  // Keep inferred (self-check) arcs distinct from stated arcs so the diagram
  // highlights how the brain checks sources against each other.
  const arcMap = new Map<string, { from: GroupId; to: GroupId; inferred: boolean; relations: SchemaRelationDetail[] }>()
  const inferredRelations: SchemaRelationDetail[] = []

  for (const rel of raw.relations) {
    const detail: SchemaRelationDetail = {
      id: rel.id,
      label: rel.label,
      fromLabels: rel.from.map((c) => CLASSES[c].label),
      toLabels: rel.to.map((c) => CLASSES[c].label),
      fromClasses: rel.from,
      toClasses: rel.to,
      inferred: rel.inferred,
      count: rel.count,
    }
    if (rel.inferred) inferredRelations.push(detail)

    const fromGroups = [...new Set(rel.from.map(groupOf))]
    const toGroups = [...new Set(rel.to.map(groupOf))]

    for (const fg of fromGroups) {
      for (const tg of toGroups) {
        // Avoid duplicating symmetric undirected inferred arcs (knowledge <-> equipment) in both directions.
        const isReverseDuplicate = rel.inferred && fg !== tg && arcMap.has(`${tg}->${fg}|inferred`)
        const key = isReverseDuplicate ? `${tg}->${fg}|inferred` : `${fg}->${tg}|${rel.inferred ? 'inferred' : 'stated'}`
        const bucket = arcMap.get(key) ?? { from: isReverseDuplicate ? tg : fg, to: isReverseDuplicate ? fg : tg, inferred: rel.inferred, relations: [] }
        if (!bucket.relations.some((r) => r.id === detail.id)) bucket.relations.push(detail)
        arcMap.set(key, bucket)
      }
    }
  }

  const arcs: SchemaArc[] = [...arcMap.entries()].map(([key, bucket]) => {
    const labels = [...new Set(bucket.relations.map((r) => r.label))]
    const summary = bucket.inferred && labels.length > 1
      ? 'newer · disagrees'
      : labels.length <= 2
        ? labels.join(' · ')
        : `${labels[0]} +${labels.length - 1}`
    const count = bucket.relations.reduce((sum, r) => sum + r.count, 0)
    return {
      key,
      from: bucket.from,
      to: bucket.to,
      selfLoop: bucket.from === bucket.to,
      inferred: bucket.inferred,
      summary,
      count,
      relations: bucket.relations,
    }
  })

  // Sort topics with active entries first while keeping stable natural order for ties.
  const maxTopicCount = Math.max(1, ...raw.topics.map((t) => t.count))
  const topics: TopicSummary[] = [...raw.topics]
    .sort((a, b) => b.count - a.count)
    .map((topic) => {
      const cleaned = topic.words.map(cleanWord)
      const previewWords = cleaned.slice(0, 4)
      return {
        id: topic.id,
        label: topic.label,
        count: topic.count,
        ratio: topic.count / maxTopicCount,
        teams: topic.teams,
        previewWords,
        allWords: cleaned,
        extraWordCount: Math.max(0, cleaned.length - previewWords.length),
      }
    })

  return {
    classCount: raw.groups.reduce((n, g) => n + g.classes.length, 0),
    relationCount: raw.relations.length,
    topicCount: raw.topics.length,
    entryCount: brain.nodes.length,
    linkCount: brain.edges.length,
    findingCount: brain.findings.length,
    inferredLinkCount: inferredRelations.reduce((n, r) => n + r.count, 0),
    pillars,
    arcs,
    inferredRelations,
    topics,
  }
}

/**
 * Returns the connections touching `pillarId` (both outgoing, incoming and
 * self-loops), deduplicated by underlying relation so the inspector reads cleanly.
 */
export function relationsForPillar(blueprint: OntologyBlueprint, pillarId: GroupId): { outgoing: SchemaRelationDetail[]; incoming: SchemaRelationDetail[]; internal: SchemaRelationDetail[] } {
  const seenOut = new Set<string>()
  const seenIn = new Set<string>()
  const seenInt = new Set<string>()
  const outgoing: SchemaRelationDetail[] = []
  const incoming: SchemaRelationDetail[] = []
  const internal: SchemaRelationDetail[] = []

  for (const arc of blueprint.arcs) {
    if (arc.from === pillarId && arc.to === pillarId) {
      for (const rel of arc.relations) {
        if (!seenInt.has(rel.id)) {
          seenInt.add(rel.id)
          internal.push(rel)
        }
      }
    } else if (arc.from === pillarId) {
      for (const rel of arc.relations) {
        if (!seenOut.has(rel.id)) {
          seenOut.add(rel.id)
          outgoing.push(rel)
        }
      }
    } else if (arc.to === pillarId) {
      for (const rel of arc.relations) {
        if (!seenIn.has(rel.id)) {
          seenIn.add(rel.id)
          incoming.push(rel)
        }
      }
    }
  }

  return { outgoing, incoming, internal }
}
