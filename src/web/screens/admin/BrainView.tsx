import { useMemo, useState, type ReactNode } from 'react'
import { CLASSES, RELATIONS, TOPICS, briefFor, isA, type Brain, type BrainNode, type Brief, type Finding, type FindingKind, type TopicId } from '../../../domain/playbook'
import { Attn, Button, Chip, Display, Mono, Panel, Select, Tag, Text } from '../../ui'
import { BrainGraph } from './BrainGraph'
import { GROUPS, groupOf, layoutBrain, linksOf, litAround, placeOptions, visible, type GroupId } from './logic/brain'

const FINDING_KIND: Record<FindingKind, string> = {
  double_booking: 'Double booking',
  disagrees: 'Sources disagree',
  out_of_date: 'May be out of date',
  not_working: 'Not working',
  keeps_coming_back: 'Keeps coming back',
}

const SOURCE: Record<BrainNode['source']['table'], string> = {
  properties: 'Property data',
  units: 'Unit data',
  people: 'People directory',
  knowledge: 'Knowledge entry',
  cleaning_and_repairs: 'Cleaning and repair plan',
  emails: 'Ops mailbox',
  rules: 'Playbook rule',
  workflows: 'Playbook workflow',
  ontology: 'Topic',
}

const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

/**
 * The Playbook's brain (plan package 24): Arbio's company knowledge as one
 * graph. Pick a place to get its brief: what is known there, what needs
 * checking and who acts. Pick any entry to see where it comes from and what
 * it is linked to.
 */
export function BrainView({ brain, initialSelect = null, initialTopic = null }: { brain: Brain; initialSelect?: string | null; initialTopic?: TopicId | null }) {
  const [selectedId, setSelectedId] = useState<string | null>(initialSelect)
  const [topic, setTopic] = useState<TopicId | null>(initialTopic)
  const [hidden, setHidden] = useState<ReadonlySet<GroupId>>(new Set())

  const positions = useMemo(() => layoutBrain(brain.nodes, brain.edges), [brain])
  const shown = useMemo(() => visible(brain, hidden), [brain, hidden])
  const selected = brain.nodes.find((n) => n.id === selectedId) ?? null
  const isPlace = selected ? isA(selected.class, 'place') : false
  const brief = useMemo(() => (selected && isPlace ? briefFor(brain, { placeId: selected.id, topic }) : null), [brain, selected, isPlace, topic])
  const lit = useMemo(() => {
    if (selected) return litAround(brain, selected.id, isPlace ? topic : null)
    if (topic) return litAround(brain, `topic:${topic}`, null)
    return null
  }, [brain, selected, isPlace, topic])
  const flagged = useMemo(() => new Set(brain.findings.flatMap((f) => f.nodeIds)), [brain])
  const places = useMemo(() => placeOptions(brain), [brain])
  const topics = useMemo(() => brain.nodes.filter((n) => n.class === 'topic').map((n) => ({ value: n.source.id, label: n.label })), [brain])
  const counts = useMemo(() => {
    const byGroup = new Map<GroupId, number>()
    for (const node of brain.nodes) byGroup.set(groupOf(node.class), (byGroup.get(groupOf(node.class)) ?? 0) + 1)
    return byGroup
  }, [brain])

  const select = (id: string | null) => setSelectedId(id)
  const open = (finding: Finding) => {
    setTopic(finding.topic)
    setSelectedId(finding.placeId)
  }
  const toggle = (group: GroupId) =>
    setHidden((was) => {
      const next = new Set(was)
      if (!next.delete(group)) next.add(group)
      return next
    })

  return (
    <div className="adm-brain">
      <div className="adm-brain-bar">
        <Select
          label="Place"
          size="sm"
          className="adm-brain-pick"
          value={isPlace && selected ? selected.id : ''}
          onChange={(e) => select(e.target.value || null)}
          options={[{ value: '', label: 'All places' }, ...places]}
        />
        <Select
          label="Topic"
          size="sm"
          className="adm-brain-pick"
          value={topic ?? ''}
          onChange={(e) => setTopic((e.target.value || null) as TopicId | null)}
          options={[{ value: '', label: 'Any topic' }, ...topics]}
        />
        <div className="adm-row-8 adm-wrap" role="group" aria-label="Show in the graph">
          {GROUPS.map((group) => (
            <Chip key={group.id} shape="pill" size="sm" selected={!hidden.has(group.id)} count={counts.get(group.id) ?? 0} onClick={() => toggle(group.id)}>
              <span className="adm-brain-key" data-group={group.id} data-shape={group.shape} aria-hidden="true" />
              {group.label}
            </Chip>
          ))}
        </div>
      </div>

      <div className="adm-brain-main">
        <Panel className="adm-brain-canvas">
          <BrainGraph nodes={shown.nodes} edges={shown.edges} positions={positions} lit={lit} selectedId={selected?.id ?? null} flagged={flagged} onSelect={select} />
          <Text size="xs" tone="muted" className="adm-brain-hint">
            {brain.nodes.length} entries · {brain.edges.length} links · pulses travel across connected knowledge · crimson rings and dashed arcs need checking
          </Text>
        </Panel>

        <aside className="adm-brain-side" aria-label={selected ? `About ${selected.label}` : 'Needs checking'}>
          {brief ? (
            <BriefPanel brief={brief} onSelect={select} onClear={() => select(null)} />
          ) : selected ? (
            <EntryPanel brain={brain} node={selected} onSelect={select} onClear={() => select(null)} />
          ) : (
            <NeedsChecking findings={brain.findings} onOpen={open} />
          )}
        </aside>
      </div>
    </div>
  )
}

function NeedsChecking({ findings, onOpen }: { findings: Finding[]; onOpen: (finding: Finding) => void }) {
  return (
    <section aria-labelledby="brain-check" className="adm-stack-12">
      <div className="adm-stack-4">
        <Mono size="sm" className="muted">
          The brain compared its sources
        </Mono>
        <Display size={24} id="brain-check">
          Needs checking · {findings.length}
        </Display>
      </div>
      {findings.length === 0 && <Text tone="sec">Nothing disagrees and nothing looks out of date.</Text>}
      <ul className="adm-plain adm-stack-8">
        {findings.map((finding) => (
          <li key={finding.id}>
            <FindingCard finding={finding} action={<Button size="sm" onClick={() => onOpen(finding)}>Show in the brain</Button>} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function FindingCard({ finding, action }: { finding: Finding; action?: ReactNode }) {
  return (
    <Attn as="article" className="adm-brain-finding" aria-label={finding.title}>
      <span>
        <Tag>{FINDING_KIND[finding.kind]}</Tag>
      </span>
      <Text style={{ fontWeight: 500 }}>{finding.title}</Text>
      <Text size="sm" tone="sec">
        {finding.why}
      </Text>
      {action}
    </Attn>
  )
}

function BriefPanel({ brief, onSelect, onClear }: { brief: Brief; onSelect: (id: string) => void; onClear: () => void }) {
  const inherited = (from: { id: string; label: string }) => (from.id === brief.place.id ? null : `from ${from.label}`)
  return (
    <section aria-labelledby="brain-brief" className="adm-stack-12">
      <div className="adm-stack-4">
        <Mono size="sm" className="muted">
          Brief{brief.topic ? ` · ${TOPICS[brief.topic].label}` : ''} · {brief.layers.map((l) => l.label).reverse().join(' › ')}
        </Mono>
        <Display size={24} id="brain-brief">
          {brief.place.label}
        </Display>
      </div>

      {brief.watchOut.length > 0 && (
        <Group title="Check first">
          {brief.watchOut.map((finding) => (
            <li key={finding.id}>
              <FindingCard finding={finding} />
            </li>
          ))}
        </Group>
      )}
      {brief.notices.length > 0 && (
        <Group title="From the mailbox">
          {brief.notices.map((n) => (
            <Entry key={n.id} label={n.label} text={n.text} meta={[n.at && dayOf(n.at), inherited(n.from)]} onOpen={() => onSelect(n.id)} />
          ))}
        </Group>
      )}
      <Group title="What we know">
        {brief.facts.map((f) => (
          <Entry
            key={f.id}
            label={f.label}
            text={f.text}
            meta={[CLASSES[f.class].label, f.status && f.status !== 'operational' && f.status.replaceAll('_', ' '), f.at && dayOf(f.at), inherited(f.from)]}
            needsChecking={f.needsChecking}
            onOpen={() => onSelect(f.id)}
          />
        ))}
        {brief.facts.length === 0 && (
          <li>
            <Text size="sm" tone="sec">
              Nothing on this topic here.
            </Text>
          </li>
        )}
      </Group>
      {brief.guidance.length > 0 && (
        <Group title="Rules for this">
          {brief.guidance.map((g) => (
            <Entry key={g.id} label={g.label} text={g.text} meta={[CLASSES[g.class].label]} onOpen={() => onSelect(g.id)} />
          ))}
        </Group>
      )}
      <Group title="Who acts here">
        {brief.who.map((w) => (
          <Entry key={w.id} label={w.label} text={w.text} meta={[w.role]} onOpen={() => onSelect(w.id)} />
        ))}
      </Group>
      <Button size="sm" variant="ghost" onClick={onClear}>
        Back to everything
      </Button>
    </section>
  )
}

function EntryPanel({ brain, node, onSelect, onClear }: { brain: Brain; node: BrainNode; onSelect: (id: string) => void; onClear: () => void }) {
  const findings = brain.findings.filter((f) => f.nodeIds.includes(node.id))
  return (
    <section aria-labelledby="brain-entry" className="adm-stack-12">
      <div className="adm-stack-4">
        <Mono size="sm" className="muted">
          {CLASSES[node.class].label} · {SOURCE[node.source.table]}
          {node.at ? ` · ${dayOf(node.at)}` : ''}
        </Mono>
        <Display size={24} id="brain-entry">
          {node.label}
        </Display>
        {node.status && (
          <span>
            <Tag>{node.status.replaceAll('_', ' ')}</Tag>
          </span>
        )}
      </div>
      {node.text && <Text className="adm-pre">{node.text}</Text>}
      {node.effectiveOn && (
        <Text size="sm" tone="sec">
          Takes effect on {dayOf(node.effectiveOn)}.
        </Text>
      )}
      {findings.length > 0 && (
        <Group title="Check first">
          {findings.map((finding) => (
            <li key={finding.id}>
              <FindingCard finding={finding} />
            </li>
          ))}
        </Group>
      )}
      {linksOf(brain, node.id).map((links) => (
        <div key={`${links.rel}|${links.outgoing}`} className="adm-stack-4">
          <Mono size="sm" className="muted">
            {links.outgoing ? RELATIONS[links.rel as keyof typeof RELATIONS].label : `← ${RELATIONS[links.rel as keyof typeof RELATIONS].label}`}
          </Mono>
          <div className="adm-row-8 adm-wrap">
            {links.nodes.map((other) => (
              <Chip key={other.id} size="sm" shape="pill" onClick={() => onSelect(other.id)}>
                <span className="adm-brain-key" data-group={groupOf(other.class)} aria-hidden="true" />
                {other.label}
              </Chip>
            ))}
          </div>
        </div>
      ))}
      <Button size="sm" variant="ghost" onClick={onClear}>
        Back to everything
      </Button>
    </section>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="adm-stack-8">
      <Mono size="sm" className="muted" as="h3">
        {title}
      </Mono>
      <ul className="adm-plain adm-stack-8">{children}</ul>
    </div>
  )
}

function Entry({ label, text, meta, needsChecking, onOpen }: { label: string; text: string; meta: (string | false | null | undefined)[]; needsChecking?: boolean; onOpen: () => void }) {
  return (
    <li className="adm-brain-entry" data-check={needsChecking || undefined}>
      <Text size="xs" tone="muted">
        {[needsChecking && 'Needs checking', ...meta].filter(Boolean).join(' · ')}
      </Text>
      <Button variant="ghost" size="sm" className="adm-brain-open" onClick={onOpen}>
        {label}
      </Button>
      {text && (
        <Text size="sm" tone="sec" as="p" className="adm-clamp">
          {text}
        </Text>
      )}
    </li>
  )
}
