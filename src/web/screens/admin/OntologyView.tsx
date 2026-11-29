import { useMemo, useState } from 'react'
import { CLASSES, type Brain, type ClassId, type TeamKind, type TopicId } from '../../../domain/playbook'
import { Attn, Button, Chip, Display, Mono, Orb, Panel, Tag, Text } from '../../ui'
import { GROUPS, groupOf, type GroupId, type Shape } from './logic/brain'
import { buildOntologyBlueprint, relationsForPillar, type OntologyBlueprint, type OntologyPillar, type SchemaRelationDetail, type TopicSummary } from './logic/ontologyDiagram'
import { OntologyCircuitCanvas } from './OntologyCircuitCanvas'

const TEAM_KIND: Record<TeamKind, string> = {
  guest_communication: 'Guest Communication',
  property_management: 'Property Management',
  guest_experience: 'Guest Experience',
  central_ops: 'Central Ops',
  finops: 'FinOps',
  cleaning_partner: 'Cleaning partner',
}

const CHIP_CODE: Record<GroupId, string> = {
  place: '01',
  knowledge: '02 · CORE',
  actor: '03',
  equipment: '04',
  topic: '05',
  guidance: '06',
}

const SHAPE = Object.fromEntries(GROUPS.map((g) => [g.id, g.shape])) as Record<GroupId, Shape>

function ClassTag({ id }: { id: ClassId }) {
  const group = groupOf(id)
  return (
    <Tag>
      <span className="adm-brain-key" data-group={group} data-shape={SHAPE[group]} aria-hidden="true" />
      {CLASSES[id].label}
    </Tag>
  )
}

export type OntologyViewProps = {
  brain: Brain
  onOpenBrain?: () => void
  onExploreTopic?: (topic: TopicId) => void
}

/**
 * The ontology the brain is built on: presented as an Obsidian Macro 3D
 * blueprint around a live central Helios orb, paired with a plain-English
 * inspector and scannable topic cards. Read only: the ontology is code
 * (src/domain/playbook), so the agent and the screens cannot drift apart.
 */
export function OntologyView({ brain, onOpenBrain, onExploreTopic }: OntologyViewProps) {
  const blueprint = useMemo(() => buildOntologyBlueprint(brain), [brain])
  const [selectedPillar, setSelectedPillar] = useState<GroupId | null>(null)
  const [hoverPillar, setHoverPillar] = useState<GroupId | null>(null)
  const [expandedTopics, setExpandedTopics] = useState<ReadonlySet<TopicId>>(new Set())

  const activePillarId = hoverPillar ?? selectedPillar
  const inspectedPillar = selectedPillar ? blueprint.pillars.find((p) => p.id === selectedPillar) ?? null : null

  const toggleTopicWords = (id: TopicId) =>
    setExpandedTopics((was) => {
      const next = new Set(was)
      if (!next.delete(id)) next.add(id)
      return next
    })

  return (
    <div className="adm-onto">
      <div className="adm-onto-hero">
        <div className="adm-stack-4" style={{ flex: '1 1 360px' }}>
          <Mono size="sm" className="muted">
            How the Playbook brain thinks
          </Mono>
          <Text tone="sec">
            Everything Arbio knows fits into 6 building blocks and {blueprint.relationCount} verified link rules. Every record gets one type, and invalid links are refused automatically.
          </Text>
        </div>
        <div className="adm-onto-kpis" aria-label="Ontology summary">
          <div className="adm-onto-kpi">
            <Display size={24} as="span">
              {blueprint.pillars.length}
            </Display>
            <Mono size="sm" className="muted">
              Building blocks
            </Mono>
          </div>
          <div className="adm-onto-kpi">
            <Display size={24} as="span">
              {blueprint.classCount}
            </Display>
            <Mono size="sm" className="muted">
              Types
            </Mono>
          </div>
          <div className="adm-onto-kpi">
            <Display size={24} as="span">
              {blueprint.relationCount}
            </Display>
            <Mono size="sm" className="muted">
              Link rules
            </Mono>
          </div>
          <div className="adm-onto-kpi" data-highlight={blueprint.findingCount > 0 || undefined}>
            <Display size={24} as="span">
              {blueprint.findingCount}
            </Display>
            <Mono size="sm" className="muted">
              Auto-checks
            </Mono>
          </div>
        </div>
      </div>

      <section aria-labelledby="onto-blueprint" className="adm-stack-12">
        <div className="adm-onto-bar">
          <div className="adm-stack-2">
            <Mono size="sm" className="muted">
              Click any module on the 3D board to trace its kinds and connections
            </Mono>
            <Display size={24} id="onto-blueprint">
              Blueprint
            </Display>
          </div>
          <div className="adm-row-8 adm-wrap" role="group" aria-label="Inspect building block">
            <Chip shape="pill" size="sm" selected={selectedPillar === null} onClick={() => setSelectedPillar(null)}>
              Overview
            </Chip>
            {blueprint.pillars.map((pillar) => (
              <Chip
                key={pillar.id}
                shape="pill"
                size="sm"
                selected={selectedPillar === pillar.id}
                count={pillar.total}
                onClick={() => setSelectedPillar((cur) => (cur === pillar.id ? null : pillar.id))}
              >
                <span className="adm-brain-key" data-group={pillar.id} data-shape={pillar.shape} aria-hidden="true" />
                {pillar.label}
              </Chip>
            ))}
          </div>
        </div>

        <div className="adm-onto-main">
          <Panel className="adm-onto-stage">
            <OntologyCircuitCanvas
              blueprint={blueprint}
              activeId={activePillarId}
              selectedId={selectedPillar}
              onHover={setHoverPillar}
              onSelect={(id) => setSelectedPillar((cur) => (cur === id ? null : id))}
            />
            <Text size="xs" tone="muted" className="adm-brain-hint">
              Solid pathways: stated links from Arbio records · dashed crimson pathways: worked out automatically when sources disagree or go stale
            </Text>
          </Panel>

          <aside className="adm-onto-side" aria-label={inspectedPillar ? `${inspectedPillar.label} rules` : 'Ontology overview'}>
            {inspectedPillar ? (
              <PillarInspector
                blueprint={blueprint}
                pillar={inspectedPillar}
                onSelectPillar={setSelectedPillar}
                onClear={() => setSelectedPillar(null)}
                onOpenBrain={onOpenBrain}
              />
            ) : (
              <OverviewInspector blueprint={blueprint} onSelectPillar={setSelectedPillar} onOpenBrain={onOpenBrain} />
            )}
          </aside>
        </div>
      </section>

      <section aria-labelledby="onto-topics" className="adm-stack-12">
        <div className="adm-between adm-wrap">
          <div className="adm-stack-4">
            <Mono size="sm" className="muted">
              What a guest issue can be about · English and German recognition cues
            </Mono>
            <Display size={24} id="onto-topics">
              Topics · {blueprint.topicCount}
            </Display>
          </div>
          <Text size="sm" tone="muted">
            Sorted by how much the brain currently holds
          </Text>
        </div>
        <div className="adm-onto-topic-grid">
          {blueprint.topics.map((topic) => (
            <TopicCard
              key={topic.id}
              topic={topic}
              expanded={expandedTopics.has(topic.id)}
              onToggleWords={() => toggleTopicWords(topic.id)}
              onExplore={onExploreTopic ? () => onExploreTopic(topic.id) : undefined}
            />
          ))}
        </div>
      </section>
    </div>
  )
}

function OverviewInspector({
  blueprint,
  onSelectPillar,
  onOpenBrain,
}: {
  blueprint: OntologyBlueprint
  onSelectPillar: (id: GroupId) => void
  onOpenBrain?: () => void
}) {
  return (
    <div className="adm-stack-12">
      <div className="adm-stack-4">
        <Mono size="sm" className="muted">
          The simple picture
        </Mono>
        <Display size={24} as="h3">
          One shared model
        </Display>
        <Text size="sm" tone="sec">
          Both the AI agent and every colleague screen read the exact same graph. Click any module on the board to zoom into its types and link rules.
        </Text>
      </div>

      <Attn as="article" className="adm-onto-selfcheck" aria-label="Automatic self-checks">
        <div className="adm-row-8">
          <Orb state="think" size={26} />
          <div className="adm-stack-2">
            <Mono size="sm" className="muted">
              Worked out automatically
            </Mono>
            <Text style={{ fontWeight: 500 }}>The brain compares its own sources</Text>
          </div>
        </div>
        <Text size="sm" tone="sec">
          Two special rules are never written in a database row: the brain computes them live to catch conflicts before a guest gets the wrong code or answer.
        </Text>
        <ul className="adm-plain adm-stack-8" style={{ width: '100%' }}>
          {blueprint.inferredRelations.map((rel) => (
            <li key={rel.id} className="adm-onto-inferred-row">
              <span className="adm-onto-inferred-dot" aria-hidden="true" />
              <div className="adm-stack-2" style={{ flex: 1 }}>
                <Text size="sm" style={{ fontWeight: 500 }}>
                  {rel.label}
                </Text>
                <Text size="xs" tone="muted">
                  {rel.fromLabels.join(' or ')} → {rel.toLabels.join(' or ')}
                </Text>
              </div>
              <Mono size="sm" className="muted">
                {rel.count}
              </Mono>
            </li>
          ))}
        </ul>
      </Attn>

      <div className="adm-stack-8">
        <Mono size="sm" className="muted" as="h4">
          Jump into a block
        </Mono>
        <div className="adm-onto-quickgrid">
          {blueprint.pillars.map((pillar) => (
            <Button key={pillar.id} size="sm" variant="ghost" className="adm-onto-quickbtn" onClick={() => onSelectPillar(pillar.id)}>
              <span className="adm-brain-key" data-group={pillar.id} data-shape={pillar.shape} aria-hidden="true" />
              <span className="adm-onto-quicklabel">{pillar.label}</span>
              <Mono size="sm" className="muted">
                {pillar.total}
              </Mono>
            </Button>
          ))}
        </div>
      </div>

      {onOpenBrain && (
        <Button size="sm" variant="brand" onClick={onOpenBrain}>
          Explore live graph →
        </Button>
      )}
    </div>
  )
}

function PillarInspector({
  blueprint,
  pillar,
  onSelectPillar,
  onClear,
  onOpenBrain,
}: {
  blueprint: OntologyBlueprint
  pillar: OntologyPillar
  onSelectPillar: (id: GroupId) => void
  onClear: () => void
  onOpenBrain?: () => void
}) {
  const { outgoing, incoming, internal } = useMemo(() => relationsForPillar(blueprint, pillar.id), [blueprint, pillar.id])
  const subClasses = pillar.classes.filter((c) => c.depth === 1)
  const maxSub = Math.max(1, ...subClasses.map((c) => c.count))

  return (
    <div className="adm-stack-12">
      <div className="adm-stack-4">
        <div className="adm-row-8">
          <span className="adm-brain-key" data-group={pillar.id} data-shape={pillar.shape} aria-hidden="true" />
          <Mono size="sm" className="muted">
            {CHIP_CODE[pillar.id]} · {pillar.total} entries in the brain
          </Mono>
        </div>
        <Display size={24} as="h3">
          {pillar.label}
        </Display>
        <Text size="sm" tone="sec">
          {pillar.tagline}.
        </Text>
      </div>

      {subClasses.length > 0 && (
        <div className="adm-stack-8">
          <Mono size="sm" className="muted" as="h4">
            Kinds inside {pillar.label}
          </Mono>
          <ul className="adm-plain adm-stack-8">
            {subClasses.map((cls) => (
              <li key={cls.id} className="adm-onto-bar-row" data-group={pillar.id}>
                <div className="adm-between">
                  <Text size="sm" style={{ fontWeight: 500 }}>
                    {cls.label}
                  </Text>
                  <Mono size="sm" className="muted">
                    {cls.count}
                  </Mono>
                </div>
                <div className="adm-onto-meter" aria-hidden="true">
                  <span style={{ width: `${Math.max(cls.count > 0 ? 6 : 0, Math.round((cls.count / maxSub) * 100))}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {internal.length > 0 && (
        <RelationList title="Inside this block" items={internal} onPickClass={(c) => onSelectPillar(groupOf(c))} />
      )}
      {outgoing.length > 0 && (
        <RelationList title="Links out" items={outgoing} onPickClass={(c) => onSelectPillar(groupOf(c))} />
      )}
      {incoming.length > 0 && (
        <RelationList title="Linked from" items={incoming} onPickClass={(c) => onSelectPillar(groupOf(c))} />
      )}

      <div className="adm-row-8 adm-wrap">
        <Button size="sm" variant="ghost" onClick={onClear}>
          Back to overview
        </Button>
        {onOpenBrain && (
          <Button size="sm" variant="secondary" onClick={onOpenBrain}>
            Open Brain →
          </Button>
        )}
      </div>
    </div>
  )
}

function RelationList({
  title,
  items,
  onPickClass,
}: {
  title: string
  items: SchemaRelationDetail[]
  onPickClass: (cls: ClassId) => void
}) {
  return (
    <div className="adm-stack-8">
      <Mono size="sm" className="muted" as="h4">
        {title}
      </Mono>
      <ul className="adm-plain adm-stack-8">
        {items.map((rel) => (
          <li key={rel.id} className="adm-onto-rule-card" data-inferred={rel.inferred || undefined}>
            <div className="adm-between">
              <Text size="sm" style={{ fontWeight: 500 }}>
                {rel.label}
              </Text>
              <Mono size="sm" className="muted">
                {rel.count}
                {rel.inferred ? ' · auto' : ''}
              </Mono>
            </div>
            <div className="adm-onto-rule-flow">
              <div className="adm-row-6 adm-wrap">
                {rel.fromClasses.map((c) => (
                  <span key={`f-${c}`} onClick={() => onPickClass(c)} className="adm-onto-tag-link">
                    <ClassTag id={c} />
                  </span>
                ))}
              </div>
              <Mono size="sm" className="muted" aria-hidden="true">
                →
              </Mono>
              <div className="adm-row-6 adm-wrap">
                {rel.toClasses.map((c) => (
                  <span key={`t-${c}`} onClick={() => onPickClass(c)} className="adm-onto-tag-link">
                    <ClassTag id={c} />
                  </span>
                ))}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

function TopicCard({
  topic,
  expanded,
  onToggleWords,
  onExplore,
}: {
  topic: TopicSummary
  expanded: boolean
  onToggleWords: () => void
  onExplore?: () => void
}) {
  const words = expanded ? topic.allWords : topic.previewWords
  return (
    <Panel as="article" className="adm-onto-tcard" data-empty={topic.count === 0 || undefined}>
      <div className="adm-between">
        <Text style={{ fontWeight: 500 }}>{topic.label}</Text>
        <Mono size="sm" className="muted">
          {topic.count}
        </Mono>
      </div>
      <div className="adm-onto-tbar" aria-hidden="true">
        <span style={{ width: `${Math.max(topic.count > 0 ? 8 : 0, Math.round(topic.ratio * 100))}%` }} />
      </div>
      <div className="adm-row-6 adm-wrap">
        {topic.teams.map((team) => (
          <Tag key={team}>{TEAM_KIND[team]}</Tag>
        ))}
      </div>
      <Text size="xs" tone="sec" className="adm-onto-cues">
        {words.join(' · ')}
        {!expanded && topic.extraWordCount > 0 ? ` · +${topic.extraWordCount} more` : ''}
      </Text>
      <div className="adm-onto-tfoot">
        {topic.extraWordCount > 0 && (
          <Button size="sm" variant="ghost" onClick={onToggleWords}>
            {expanded ? 'Fewer cues' : 'All cues'}
          </Button>
        )}
        {onExplore && topic.count > 0 && (
          <Button size="sm" variant="ghost" onClick={onExplore}>
            In Brain →
          </Button>
        )}
      </div>
    </Panel>
  )
}
