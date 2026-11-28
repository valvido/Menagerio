import { useMemo } from 'react'
import { CLASSES, type Brain, type ClassId, type TeamKind } from '../../../domain/playbook'
import { Display, Mono, Panel, Tag, Text } from '../../ui'
import { GROUPS, groupOf, ontologyOf } from './logic/brain'

const TEAM_KIND: Record<TeamKind, string> = {
  guest_communication: 'Guest Communication',
  property_management: 'Property Management',
  guest_experience: 'Guest Experience',
  central_ops: 'Central Ops',
  finops: 'FinOps',
  cleaning_partner: 'Cleaning partner',
}

const SHAPE = Object.fromEntries(GROUPS.map((g) => [g.id, g.shape])) as Record<string, string>

/** A class as a small tag with its group's colour and shape. */
function ClassTag({ id }: { id: ClassId }) {
  return (
    <Tag>
      <span className="adm-brain-key" data-group={groupOf(id)} data-shape={SHAPE[groupOf(id)]} aria-hidden="true" />
      {CLASSES[id].label}
    </Tag>
  )
}

/**
 * The ontology the brain is built on (plan package 24): which kinds of things
 * Arbio knows about, how they may be linked, and the topics a problem can be
 * about, each with how much of it the brain holds today. Read only: the
 * ontology is code (src/domain/playbook), so the agent and the screens cannot
 * drift apart.
 */
export function OntologyView({ brain }: { brain: Brain }) {
  const ontology = useMemo(() => ontologyOf(brain), [brain])
  const classCount = ontology.groups.reduce((n, g) => n + g.classes.length, 0)

  return (
    <div className="adm-onto">
      <Text tone="sec">
        {classCount} classes, {ontology.relations.length} kinds of link and {ontology.topics.length} topics. Every entry of the brain has one class, and the brain refuses a link the ontology does not allow.
      </Text>

      <section aria-labelledby="onto-classes" className="adm-stack-12">
        <div className="adm-stack-4">
          <Mono size="sm" className="muted">
            What Arbio knows about · entries in the brain
          </Mono>
          <Display size={24} id="onto-classes">
            Classes
          </Display>
        </div>
        <div className="adm-onto-classes">
          {ontology.groups.map((group) => (
            <Panel as="section" key={group.id} className="adm-onto-group" aria-label={group.label}>
              <ul className="adm-plain adm-stack-4">
                {group.classes.map((cls) => (
                  <li key={cls.id} className="adm-onto-class" data-depth={cls.depth}>
                    <span className="adm-onto-name">
                      {cls.depth === 0 && <span className="adm-brain-key" data-group={group.id} data-shape={group.shape} aria-hidden="true" />}
                      {cls.label}
                    </span>
                    <Mono size="sm" className="muted">
                      {cls.count}
                    </Mono>
                  </li>
                ))}
              </ul>
            </Panel>
          ))}
        </div>
      </section>

      <section aria-labelledby="onto-links" className="adm-stack-12">
        <div className="adm-stack-4">
          <Mono size="sm" className="muted">
            How they may be linked · links in the brain
          </Mono>
          <Display size={24} id="onto-links">
            Links
          </Display>
        </div>
        <ul className="adm-plain adm-onto-links">
          {ontology.relations.map((relation) => (
            <li key={relation.id} style={{ display: 'contents' }}>
              <span className="adm-onto-ends" data-side="from">
                {relation.from.map((id) => (
                  <ClassTag key={id} id={id} />
                ))}
              </span>
              <Text className="adm-onto-arrow" style={{ fontWeight: 500 }}>
                {relation.label} →
              </Text>
              <span className="adm-onto-ends">
                {relation.to.map((id) => (
                  <ClassTag key={id} id={id} />
                ))}
              </span>
              <Mono size="sm" className="muted">
                {relation.count}
                {relation.inferred ? ' · worked out' : ''}
              </Mono>
            </li>
          ))}
        </ul>
        <Text size="sm" tone="muted">
          A class stands for all its kinds: "Place" is a city, property, building or unit. "Worked out" links are not in any record: the brain adds them when it compares its sources.
        </Text>
      </section>

      <section aria-labelledby="onto-topics" className="adm-stack-12">
        <div className="adm-stack-4">
          <Mono size="sm" className="muted">
            What a problem can be about · entries on it
          </Mono>
          <Display size={24} id="onto-topics">
            Topics
          </Display>
        </div>
        <Panel className="adm-onto-topics">
          <div className="adm-onto-topic">
            <Mono size="sm" className="muted">
              Topic
            </Mono>
            <Mono size="sm" className="muted">
              Words in notes, jobs and emails
            </Mono>
            <Mono size="sm" className="muted">
              Teams
            </Mono>
            <Mono size="sm" className="muted">
              Entries
            </Mono>
          </div>
          {ontology.topics.map((topic) => (
            <div key={topic.id} className="adm-onto-topic">
              <Text style={{ fontWeight: 500 }}>{topic.label}</Text>
              <Text size="sm" tone="sec">
                {topic.words.map((w) => w.replace(/\*$/, '…')).join(', ')}
              </Text>
              <Text size="sm">{topic.teams.map((t) => TEAM_KIND[t]).join(', ')}</Text>
              <Mono size="sm" className="muted">
                {topic.count}
              </Mono>
            </div>
          ))}
        </Panel>
      </section>
    </div>
  )
}
