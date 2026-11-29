import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  CLASSES,
  RELATIONS,
  TOPICS,
  briefFor,
  isA,
  type Brain,
  type BrainNode,
  type Brief,
  type ClassId,
  type Finding,
  type FindingKind,
  type TopicId,
} from '../../../domain/playbook'
import { Button, Chip, Display, Icon, Input, Mono, Orb, Pill, Select, Tag, Text, type IconName, type OrbState } from '../../ui'
import { BrainGraph } from './BrainGraph'
import { GROUPS, groupOf, linksOf, litAround, placeOptions, type GroupId } from './logic/brain'
import {
  answerBrainQuestion,
  brainStarterPrompts,
  buildBrainArchitecture,
  filterSectorEntries,
  type BrainAnswer,
  type BrainSector,
} from './logic/brainArchitecture'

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

const SHORT_GROUP_LABEL: Record<GroupId, string> = {
  place: 'Places',
  knowledge: 'Knowledge',
  actor: 'People',
  topic: 'Topics',
  equipment: 'Equipment',
  guidance: 'Rules',
}

const GROUP_ICON: Record<GroupId, IconName> = {
  place: 'building',
  knowledge: 'playbook',
  actor: 'team',
  topic: 'hash',
  equipment: 'device',
  guidance: 'workflows',
}

const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

type DrawerMode = 'checks' | 'sector' | 'node' | 'ask' | null

type AskEntry = {
  id: string
  role: 'user' | 'brain'
  text: string
  jumps?: BrainAnswer['jumps']
}

export type BrainViewProps = {
  brain: Brain
  initialSelect?: string | null
  initialTopic?: TopicId | null
  /** Optional Playbook tab switcher embedded cleanly into the floating obsidian glass top bar. */
  viewSwitch?: ReactNode
}

/**
 * The Playbook's AI Knowledge Brain (Obsidian Macro 3D Architecture):
 * full-bleed Blender-style 3D architectural diorama organizing all company
 * knowledge into 6 logical extruded sectors around the live central Helios AI
 * core, paired with a floating obsidian glass top bar and slide-over inspector
 * drawer (Needs checking, Sector Knowledge Explorer, Place AI Context Brief,
 * Entry Provenance, and Ask the AI Brain).
 */
export function BrainView({ brain, initialSelect = null, initialTopic = null, viewSwitch }: BrainViewProps) {
  const architecture = useMemo(() => buildBrainArchitecture(brain), [brain])
  const starters = useMemo(() => brainStarterPrompts(brain), [brain])
  const places = useMemo(() => placeOptions(brain), [brain])
  const topics = useMemo(() => brain.nodes.filter((n) => n.class === 'topic').map((n) => ({ value: n.source.id, label: n.label })), [brain])
  const flagged = useMemo(() => new Set(brain.findings.flatMap((f) => f.nodeIds)), [brain])
  const aiReadableTotal = useMemo(() => brain.nodes.filter((n) => !n.staffOnly).length, [brain.nodes])

  const [selectedId, setSelectedId] = useState<string | null>(initialSelect)
  const [topic, setTopic] = useState<TopicId | null>(initialTopic)
  const [activeGroup, setActiveGroup] = useState<GroupId | null>(null)
  const [drawerMode, setDrawerMode] = useState<DrawerMode>(() => (initialSelect ? 'node' : brain.findings.length > 0 ? 'checks' : null))
  const [askHighlight, setAskHighlight] = useState<ReadonlySet<string> | null>(null)
  const [orbState, setOrbState] = useState<OrbState>('listen')
  const [pulseSignal, setPulseSignal] = useState(0)
  const [askInput, setAskInput] = useState('')
  const [askThinking, setAskThinking] = useState(false)
  const [askThread, setAskThread] = useState<AskEntry[]>([
    {
      id: 'welcome',
      role: 'brain',
      text: `Indexing ${brain.nodes.length} entries across 6 sectors (${aiReadableTotal} AI-readable). Ask about any apartment, heating/wifi issue, on-call contact, rule, or conflict.`,
    },
  ])

  const t1Ref = useRef<number | null>(null)
  const t2Ref = useRef<number | null>(null)

  const selected = useMemo(() => (selectedId ? (brain.nodes.find((n) => n.id === selectedId) ?? null) : null), [brain.nodes, selectedId])
  const isPlace = selected ? isA(selected.class, 'place') : false
  const brief = useMemo(() => (selected && isPlace ? briefFor(brain, { placeId: selected.id, topic }) : null), [brain, selected, isPlace, topic])
  const activeSector = useMemo(() => (activeGroup ? (architecture.sectorById.get(activeGroup) ?? null) : null), [architecture, activeGroup])

  const lit = useMemo(() => {
    if (askHighlight && askHighlight.size > 0) return new Set(askHighlight)
    if (selected) return litAround(brain, selected.id, isPlace ? topic : null)
    if (topic) return litAround(brain, `topic:${topic}`, null)
    return null
  }, [askHighlight, brain, selected, isPlace, topic])

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && drawerMode) {
        setDrawerMode(null)
        setAskHighlight(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      if (t1Ref.current) window.clearTimeout(t1Ref.current)
      if (t2Ref.current) window.clearTimeout(t2Ref.current)
    }
  }, [drawerMode])

  const selectNode = useCallback(
    (id: string | null) => {
      setAskHighlight(null)
      setSelectedId(id)
      if (id) {
        const node = brain.nodes.find((n) => n.id === id)
        if (node) setActiveGroup(groupOf(node.class))
        setDrawerMode('node')
        setPulseSignal((n) => n + 1)
      } else {
        setActiveGroup(null)
        setDrawerMode(brain.findings.length > 0 ? 'checks' : null)
      }
    },
    [brain.nodes, brain.findings.length],
  )

  const selectGroup = useCallback((group: GroupId | null) => {
    setAskHighlight(null)
    setSelectedId(null)
    setActiveGroup(group)
    if (group) {
      setDrawerMode('sector')
      setPulseSignal((n) => n + 1)
    } else {
      setDrawerMode(null)
    }
  }, [])

  const openFinding = useCallback((finding: Finding) => {
    setAskHighlight(null)
    setTopic(finding.topic)
    setSelectedId(finding.placeId)
    setActiveGroup('place')
    setDrawerMode('node')
    setPulseSignal((n) => n + 1)
  }, [])

  const openAsk = useCallback(() => {
    if (drawerMode === 'ask') {
      setDrawerMode(null)
      setAskHighlight(null)
      setOrbState('listen')
      return
    }
    setSelectedId(null)
    setActiveGroup(null)
    setDrawerMode('ask')
    setOrbState('listen')
  }, [drawerMode])

  const submitAsk = useCallback(
    (raw: string) => {
      const q = raw.trim()
      if (!q) return
      if (t1Ref.current) window.clearTimeout(t1Ref.current)
      if (t2Ref.current) window.clearTimeout(t2Ref.current)
      setAskInput('')
      setAskThread((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text: q }])
      setAskThinking(true)
      setOrbState('think')
      setPulseSignal((n) => n + 1)

      const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
      t1Ref.current = window.setTimeout(() => {
        const ans = answerBrainQuestion(q, brain)
        setAskThinking(false)
        setAskThread((prev) => [...prev, { id: `b-${Date.now()}`, role: 'brain', text: ans.text, jumps: ans.jumps }])
        setAskHighlight(ans.nodeIds.length > 0 ? new Set(ans.nodeIds) : null)
        setOrbState('speak')
        setPulseSignal((n) => n + 1)

        t2Ref.current = window.setTimeout(() => {
          setOrbState('listen')
        }, reduced ? 80 : 2200)
      }, reduced ? 40 : 420)
    },
    [brain],
  )

  function handleAskForm(e: FormEvent) {
    e.preventDefault()
    submitAsk(askInput)
  }

  const drawerLabel =
    drawerMode === 'ask'
      ? 'Ask the AI Brain'
      : drawerMode === 'node' && selected
        ? `About ${selected.label}`
        : drawerMode === 'sector' && activeSector
          ? `About ${activeSector.label}`
          : 'Needs checking'

  return (
    <div className={drawerMode ? 'brn-stage is-drawer-open' : 'brn-stage'}>
      <BrainGraph
        brain={brain}
        architecture={architecture}
        lit={lit}
        selectedId={selected?.id ?? null}
        activeGroup={activeGroup}
        flagged={flagged}
        drawerOpen={Boolean(drawerMode)}
        askOpen={drawerMode === 'ask'}
        orbState={orbState}
        pulseSignal={pulseSignal}
        onSelectNode={selectNode}
        onSelectGroup={selectGroup}
        onOpenAsk={openAsk}
      />

      {/* Two-Row Floating Translucent Glass Header (zero wrapping collisions at any width) */}
      <header className="brn-header-stack">
        <div className="brn-topbar">
          <div className="brn-brand">
            <span className="brn-brand-dot" aria-hidden="true" />
            <Display size={20} as="h1">
              Brain
            </Display>
            <Mono size="sm" className="muted">
              {brain.nodes.length} entries · {aiReadableTotal} AI
            </Mono>
          </div>

          <div className="brn-actions">
            <Button
              size="sm"
              variant="ghost"
              className={drawerMode === 'checks' ? 'brn-ctrl is-alert-on' : brain.findings.length > 0 ? 'brn-ctrl has-alert' : 'brn-ctrl'}
              onClick={() => {
                if (drawerMode === 'checks') {
                  setDrawerMode(null)
                } else {
                  setSelectedId(null)
                  setActiveGroup(null)
                  setAskHighlight(null)
                  setDrawerMode('checks')
                }
              }}
            >
              {brain.findings.length > 0 && <span className="brn-pip-red" aria-hidden="true" />}
              Check {brain.findings.length}
            </Button>
            <Button size="sm" variant="ghost" className={drawerMode === 'ask' ? 'brn-ctrl is-on' : 'brn-ctrl'} onClick={openAsk}>
              Ask Brain
            </Button>
            {viewSwitch && <div className="brn-view-switch">{viewSwitch}</div>}
          </div>
        </div>

        <div className={drawerMode ? 'brn-subbar is-drawer-open' : 'brn-subbar'}>
          <nav className="brn-filters" aria-label="Knowledge groups">
            <Chip
              shape="pill"
              size="sm"
              selected={activeGroup === null && !selectedId && drawerMode !== 'ask'}
              count={brain.nodes.length}
              className="brn-fchip"
              onClick={() => {
                setSelectedId(null)
                setActiveGroup(null)
                setTopic(null)
                setAskHighlight(null)
                setDrawerMode(null)
              }}
            >
              All
            </Chip>
            {architecture.sectors.map((sector) => (
              <Chip
                key={sector.id}
                shape="pill"
                size="sm"
                selected={activeGroup === sector.id}
                count={sector.total}
                className="brn-fchip"
                onClick={() => selectGroup(activeGroup === sector.id ? null : sector.id)}
              >
                <span className="brn-grp-ico" aria-hidden="true">
                  <Icon name={GROUP_ICON[sector.id]} size={13} />
                </span>
                {SHORT_GROUP_LABEL[sector.id]}
              </Chip>
            ))}
          </nav>

          <div className="brn-context-bar" role="region" aria-label="Filter brain context">
            <Select
              label="Place"
              hideLabel
              size="sm"
              className="brn-pick"
              value={isPlace && selected ? selected.id : ''}
              onChange={(e) => selectNode(e.target.value || null)}
              options={[{ value: '', label: 'All places' }, ...places]}
            />
            <Select
              label="Topic"
              hideLabel
              size="sm"
              className="brn-pick"
              value={topic ?? ''}
              onChange={(e) => {
                const next = (e.target.value || null) as TopicId | null
                setTopic(next)
                setAskHighlight(null)
                if (next && !selected) setPulseSignal((n) => n + 1)
              }}
              options={[{ value: '', label: 'Any topic' }, ...topics]}
            />
            {(selected || topic || activeGroup || askHighlight) && (
              <Button
                size="sm"
                variant="ghost"
                className="brn-clear-btn"
                onClick={() => {
                  setSelectedId(null)
                  setTopic(null)
                  setActiveGroup(null)
                  setAskHighlight(null)
                  setDrawerMode(brain.findings.length > 0 ? 'checks' : null)
                }}
              >
                Clear
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* Floating Frosted Obsidian Glass Right Inspector Drawer */}
      <aside className={drawerMode ? 'brn-drawer is-open' : 'brn-drawer'} aria-label={drawerLabel} aria-hidden={!drawerMode}>
        {drawerMode === 'node' && brief ? (
          <BriefPanel brief={brief} onSelect={selectNode} onBack={() => selectNode(null)} onClose={() => setDrawerMode(null)} />
        ) : drawerMode === 'node' && selected ? (
          <EntryPanel brain={brain} node={selected} onSelect={selectNode} onBack={() => selectNode(null)} onClose={() => setDrawerMode(null)} />
        ) : drawerMode === 'sector' && activeSector ? (
          <SectorExplorerPanel
            key={activeSector.id}
            brain={brain}
            sector={activeSector}
            flagged={flagged}
            onSelectNode={selectNode}
            onClose={() => setDrawerMode(null)}
          />
        ) : drawerMode === 'ask' ? (
          <AskBrainPanel
            brain={brain}
            orbState={orbState}
            starters={starters}
            thread={askThread}
            thinking={askThinking}
            input={askInput}
            highlightCount={askHighlight?.size ?? 0}
            onInput={setAskInput}
            onSubmit={handleAskForm}
            onPrompt={submitAsk}
            onJump={selectNode}
            onClearHighlight={() => setAskHighlight(null)}
            onClose={() => {
              setDrawerMode(null)
              setAskHighlight(null)
            }}
          />
        ) : (
          <NeedsCheckingPanel findings={brain.findings} onOpen={openFinding} onClose={() => setDrawerMode(null)} />
        )}
      </aside>
    </div>
  )
}

function NeedsCheckingPanel({ findings, onOpen, onClose }: { findings: Finding[]; onOpen: (finding: Finding) => void; onClose: () => void }) {
  return (
    <>
      <div className="brn-drawer-head">
        <div className="adm-stack-4" style={{ flex: 1, minWidth: 0 }}>
          <Mono size="sm" className="muted">
            The brain compared its sources
          </Mono>
          <Display size={20} as="h2" id="brain-check">
            Needs checking · {findings.length}
          </Display>
        </div>
        <Button size="sm" variant="ghost" icon={<Icon name="close" size={14} />} label="Close panel" onClick={onClose} />
      </div>
      <div className="brn-drawer-body">
        {findings.length === 0 && <Text size="sm" tone="sec">Nothing disagrees and nothing looks out of date.</Text>}
        <ul className="adm-plain adm-stack-8">
          {findings.map((finding) => (
            <li key={finding.id}>
              <FindingCard
                finding={finding}
                action={
                  <Button size="sm" variant="secondary" onClick={() => onOpen(finding)}>
                    Show in the brain
                  </Button>
                }
              />
            </li>
          ))}
        </ul>
      </div>
    </>
  )
}

function FindingCard({ finding, action }: { finding: Finding; action?: ReactNode }) {
  return (
    <article className="brn-finding" aria-label={finding.title}>
      <div className="adm-row-8">
        <Tag>{FINDING_KIND[finding.kind]}</Tag>
        {finding.staffOnly && (
          <Mono size="sm" className="muted">
            Staff only
          </Mono>
        )}
      </div>
      <Text size="sm" style={{ fontWeight: 500 }}>
        {finding.title}
      </Text>
      <Text size="xs" tone="sec">
        {finding.why}
      </Text>
      {action}
    </article>
  )
}

function SectorExplorerPanel({
  brain,
  sector,
  flagged,
  onSelectNode,
  onClose,
}: {
  brain: Brain
  sector: BrainSector
  flagged: ReadonlySet<string>
  onSelectNode: (id: string) => void
  onClose: () => void
}) {
  const [cls, setCls] = useState<ClassId | 'all'>('all')
  const [query, setQuery] = useState('')
  const [onlyAlerts, setOnlyAlerts] = useState(false)

  const subClasses = useMemo(() => {
    const counts = new Map<ClassId, number>()
    for (const n of brain.nodes) {
      if (groupOf(n.class) !== sector.id) continue
      counts.set(n.class, (counts.get(n.class) ?? 0) + 1)
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])
  }, [brain.nodes, sector.id])

  const entries = useMemo(
    () => filterSectorEntries(brain, sector.id, { cls, query, alertsOnly: onlyAlerts }),
    [brain, sector.id, cls, query, onlyAlerts],
  )

  return (
    <>
      <div className="brn-drawer-head">
        <div className="adm-stack-4" style={{ flex: 1, minWidth: 0 }}>
          <div className="adm-row-8">
            <span className="brn-grp-ico is-accent" aria-hidden="true">
              <Icon name={GROUP_ICON[sector.id]} size={14} />
            </span>
            <Mono size="sm" className="muted">
              {sector.code} · {sector.total} entries · {sector.aiReadableCount} AI-readable
            </Mono>
          </div>
          <Display size={20} as="h2">
            {sector.label}
          </Display>
          <Text size="xs" tone="sec">
            {sector.tagline}
          </Text>
        </div>
        <Button size="sm" variant="ghost" icon={<Icon name="close" size={14} />} label="Close panel" onClick={onClose} />
      </div>

      <div className="brn-drawer-body">
        <Input
          label={`Search ${sector.label.toLowerCase()}`}
          hideLabel
          size="sm"
          placeholder={`Search inside ${sector.label.toLowerCase()}…`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        {(subClasses.length > 1 || sector.alertCount > 0) && (
          <div className="adm-row-6 adm-wrap" role="group" aria-label={`Filter ${sector.label} by kind`}>
            <Chip shape="pill" size="sm" className="brn-subchip" selected={cls === 'all' && !onlyAlerts} onClick={() => { setCls('all'); setOnlyAlerts(false) }}>
              All {sector.total}
            </Chip>
            {subClasses.map(([cid, count]) => (
              <Chip
                key={cid}
                shape="pill"
                size="sm"
                className="brn-subchip"
                selected={cls === cid}
                onClick={() => {
                  setOnlyAlerts(false)
                  setCls((cur) => (cur === cid ? 'all' : cid))
                }}
              >
                {CLASSES[cid].plural} {count}
              </Chip>
            ))}
            {sector.alertCount > 0 && (
              <Chip
                shape="pill"
                size="sm"
                className="brn-subchip is-danger"
                selected={onlyAlerts}
                onClick={() => {
                  setCls('all')
                  setOnlyAlerts((v) => !v)
                }}
              >
                Check {sector.alertCount}
              </Chip>
            )}
          </div>
        )}

        <ul className="adm-plain adm-stack-6">
          {entries.map((item) => {
            const isFlag = flagged.has(item.id)
            return (
              <li key={item.id}>
                <Button variant="ghost" className="brn-list-card" data-check={isFlag || undefined} onClick={() => onSelectNode(item.id)}>
                  <span className="adm-between" style={{ width: '100%' }}>
                    <Mono size="sm" className="muted">
                      {CLASSES[item.class].label}
                      {item.at ? ` · ${dayOf(item.at)}` : ''}
                    </Mono>
                    {isFlag ? (
                      <Mono size="sm" className="adm-danger">
                        Check
                      </Mono>
                    ) : item.staffOnly ? (
                      <Mono size="sm" className="muted">
                        Staff only
                      </Mono>
                    ) : (
                      <Mono size="sm" className="brn-ai-badge">
                        AI
                      </Mono>
                    )}
                  </span>
                  <span className="brn-list-title">{item.label}</span>
                  {item.text && (
                    <Text size="xs" tone="sec" as="span" className="adm-clamp-2">
                      {item.text}
                    </Text>
                  )}
                </Button>
              </li>
            )
          })}
          {entries.length === 0 && (
            <li>
              <Text size="sm" tone="sec">
                No matching entries in {sector.label}.
              </Text>
            </li>
          )}
        </ul>
      </div>
    </>
  )
}

function BriefPanel({
  brief,
  onSelect,
  onBack,
  onClose,
}: {
  brief: Brief
  onSelect: (id: string) => void
  onBack: () => void
  onClose: () => void
}) {
  const inherited = (from: { id: string; label: string }) => (from.id === brief.place.id ? null : `from ${from.label}`)
  return (
    <>
      <div className="brn-drawer-head">
        <div className="adm-stack-4" style={{ flex: 1, minWidth: 0 }}>
          <Mono size="sm" className="muted">
            AI Brief{brief.topic ? ` · ${TOPICS[brief.topic].label}` : ''} · {brief.layers.map((l) => l.label).reverse().join(' › ')}
          </Mono>
          <Display size={20} as="h2" id="brain-brief">
            {brief.place.label}
          </Display>
        </div>
        <Button size="sm" variant="ghost" icon={<Icon name="close" size={14} />} label="Close panel" onClick={onClose} />
      </div>

      <div className="brn-drawer-body">
        <div className="brn-brief-meta">
          <div className="brn-meta-cell">
            <Mono size="sm" className="muted">
              Facts
            </Mono>
            <Text size="sm" style={{ fontWeight: 500 }}>
              {brief.facts.length}
            </Text>
          </div>
          <div className="brn-meta-cell">
            <Mono size="sm" className="muted">
              Mailbox
            </Mono>
            <Text size="sm" style={{ fontWeight: 500 }}>
              {brief.notices.length}
            </Text>
          </div>
          <div className="brn-meta-cell">
            <Mono size="sm" className="muted">
              Who acts
            </Mono>
            <Text size="sm" style={{ fontWeight: 500 }}>
              {brief.who.length}
            </Text>
          </div>
          <div className="brn-meta-cell" data-alert={brief.watchOut.length > 0 || undefined}>
            <Mono size="sm" className="muted">
              Alerts
            </Mono>
            <Text size="sm" style={{ fontWeight: 500 }}>
              {brief.watchOut.length}
            </Text>
          </div>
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
      </div>

      <div className="brn-drawer-foot">
        <Button size="sm" variant="ghost" onClick={onBack}>
          Back to everything
        </Button>
      </div>
    </>
  )
}

function EntryPanel({
  brain,
  node,
  onSelect,
  onBack,
  onClose,
}: {
  brain: Brain
  node: BrainNode
  onSelect: (id: string) => void
  onBack: () => void
  onClose: () => void
}) {
  const findings = brain.findings.filter((f) => f.nodeIds.includes(node.id))
  const group = groupOf(node.class)
  return (
    <>
      <div className="brn-drawer-head">
        <div className="adm-stack-4" style={{ flex: 1, minWidth: 0 }}>
          <div className="adm-row-8 adm-wrap">
            <span className="brn-grp-ico is-accent" aria-hidden="true">
              <Icon name={GROUP_ICON[group]} size={14} />
            </span>
            <Mono size="sm" className="muted">
              {CLASSES[node.class].label} · {SOURCE[node.source.table]}
              {node.at ? ` · ${dayOf(node.at)}` : ''}
            </Mono>
          </div>
          <Display size={20} as="h2" id="brain-entry">
            {node.label}
          </Display>
          <div className="adm-row-6 adm-wrap">
            <Pill tone={node.staffOnly ? 'wait' : 'needs'}>{node.staffOnly ? 'Staff only' : 'AI context'}</Pill>
            {node.status && <Tag>{node.status.replaceAll('_', ' ')}</Tag>}
          </div>
        </div>
        <Button size="sm" variant="ghost" icon={<Icon name="close" size={14} />} label="Close panel" onClick={onClose} />
      </div>

      <div className="brn-drawer-body">
        {node.text && (
          <div className="brn-entry-body">
            <Text size="sm" className="adm-pre">
              {node.text}
            </Text>
          </div>
        )}
        {node.effectiveOn && (
          <Text size="xs" tone="sec">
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
          <div key={`${links.rel}|${links.outgoing}`} className="adm-stack-6">
            <Mono size="sm" className="muted">
              {links.outgoing ? RELATIONS[links.rel as keyof typeof RELATIONS].label : `← ${RELATIONS[links.rel as keyof typeof RELATIONS].label}`}
            </Mono>
            <div className="adm-row-6 adm-wrap">
              {links.nodes.map((other) => (
                <Chip key={other.id} size="sm" shape="pill" className="brn-link-chip" onClick={() => onSelect(other.id)}>
                  <span className="brn-grp-ico" aria-hidden="true">
                    <Icon name={GROUP_ICON[groupOf(other.class)]} size={12} />
                  </span>
                  {other.label}
                </Chip>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="brn-drawer-foot">
        <Button size="sm" variant="ghost" onClick={onBack}>
          Back to everything
        </Button>
      </div>
    </>
  )
}

function AskBrainPanel({
  brain,
  orbState,
  starters,
  thread,
  thinking,
  input,
  highlightCount,
  onInput,
  onSubmit,
  onPrompt,
  onJump,
  onClearHighlight,
  onClose,
}: {
  brain: Brain
  orbState: OrbState
  starters: string[]
  thread: AskEntry[]
  thinking: boolean
  input: string
  highlightCount: number
  onInput: (val: string) => void
  onSubmit: (e: FormEvent) => void
  onPrompt: (q: string) => void
  onJump: (id: string) => void
  onClearHighlight: () => void
  onClose: () => void
}) {
  return (
    <>
      <div className="brn-drawer-head">
        <Orb state={orbState} size={34} theme="dark" />
        <div className="adm-stack-4" style={{ flex: 1, minWidth: 0 }}>
          <div className="adm-row-8 adm-wrap">
            <Display size={20} as="h2">
              Ask the AI Brain
            </Display>
            <Pill tone={orbState === 'think' || orbState === 'speak' ? 'needs' : 'agent'}>
              {orbState === 'think' ? 'Scanning' : orbState === 'speak' ? 'Illuminated' : 'Ready'}
            </Pill>
          </div>
          <Mono size="sm" className="muted">
            {brain.nodes.length} entries · {brain.edges.length} links · {GROUPS.length} sectors
          </Mono>
        </div>
        <Button size="sm" variant="ghost" icon={<Icon name="close" size={14} />} label="Close panel" onClick={onClose} />
      </div>

      <div className="brn-drawer-body">
        {highlightCount > 0 && (
          <div className="agt-cb-hl-bar">
            <Text size="xs">
              Illuminating {highlightCount} connected node{highlightCount === 1 ? '' : 's'} in 3D
            </Text>
            <Button size="sm" variant="ghost" onClick={onClearHighlight}>
              Clear
            </Button>
          </div>
        )}

        <div className="agt-cb-starters">
          {starters.map((prompt) => (
            <Button key={prompt} size="sm" variant="ghost" className="agt-cb-starter" onClick={() => onPrompt(prompt)}>
              {prompt}
            </Button>
          ))}
        </div>

        <div className="adm-stack-10">
          {thread.map((msg) => (
            <div key={msg.id} className={msg.role === 'user' ? 'agt-cb-ask-msg is-user' : 'agt-cb-ask-msg is-sup'}>
              <Text size="sm">{msg.text}</Text>
              {msg.jumps && msg.jumps.length > 0 && (
                <div className="agt-cb-jump-row">
                  {msg.jumps.map((j) => (
                    <Button key={j.id} size="sm" variant={j.badge === 'Check' || j.badge === 'Fault' ? 'danger' : 'secondary'} onClick={() => onJump(j.id)}>
                      {j.label} ↗
                    </Button>
                  ))}
                </div>
              )}
            </div>
          ))}
          {thinking && (
            <Mono size="sm" style={{ color: 'var(--color-brand)' }}>
              Tracing company knowledge across 6 sectors…
            </Mono>
          )}
        </div>
      </div>

      <div className="brn-drawer-foot">
        <form className="agt-cb-steer" onSubmit={onSubmit}>
          <Input
            label="Ask the AI Brain"
            hideLabel
            size="sm"
            placeholder="Ask about any place, boiler, wifi, rule, or person…"
            value={input}
            onChange={(e) => onInput(e.target.value)}
            style={{ flex: 1 }}
          />
          <Button type="submit" size="sm" variant="brand" disabled={!input.trim()}>
            Ask
          </Button>
        </form>
      </div>
    </>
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

function Entry({
  label,
  text,
  meta,
  needsChecking,
  onOpen,
}: {
  label: string
  text: string
  meta: (string | false | null | undefined)[]
  needsChecking?: boolean
  onOpen: () => void
}) {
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
