// Agents overview (Obsidian Macro 3D PCB + central Arbio Helios WebGL2 Orb):
// full-bleed octilinear circuit canvas, zero-legend floating top bar, Switches
// popover, and two slide-over right panels (Case Inspector + Ask Arbio).
// Pure view: takes props and reaches no backend module directly so it can be
// rendered and tested in isolation; AgentControlScreen wires it.
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { AGENT_LABEL, AGENTS, describeCall, type AgentSwitch, type AgentToolInfo, type ToolMode } from '../../../domain/agents'
import { LEVELS } from '../../../domain/workflows'
import { Bubble, Button, ButtonLink, Chip, Display, Icon, Input, Mono, Orb, OrbButton, Pill, SegmentedToggle, Switch, SysLine, Text, type OrbState, type PillTone } from '../../ui'
import { AgentCircuitCanvas, type HoverSnapshot } from './AgentCircuitCanvas'
import {
  answerSupervisorQuestion,
  circuitCounts,
  starterPromptsFor,
  type CircuitBranch,
  type CircuitFilter,
  type CircuitStatus,
} from './logic/agentCircuit'
import { toolSettingOf, type LiveCase, type SessionItem, type ToolRow } from './logic/agents'
import { ago, clockTime } from './logic/time'

export type CaseLabel = { guest: string; unit: string }

export type AgentControlViewProps = {
  now: Date
  branches: CircuitBranch[]
  live: LiveCase[]
  switches: Record<AgentSwitch, boolean>
  catalog: AgentToolInfo[]
  tools: ToolRow[]
  busy: boolean
  error: string | null
  /** Live conversation & tool timeline for the currently inspected branch. */
  renderCaseThread?: (branch: CircuitBranch) => ReactNode
  onSwitch(agent: AgentSwitch, on: boolean): void
  onStopAll(): void
  onTool(tool: string, mode: ToolMode, maxPerStay: number | null): void
  onPause(caseId: string): void
  onResume(caseId: string): void
  onTakeOver(caseId: string): void
  onApprove(actionId: string): void
  onTell?(caseId: string, text: string): void
}

type AskMessage = {
  id: string
  role: 'user' | 'supervisor'
  text: string
  caseIds?: string[]
}

const STATUS_LOOK: Record<CircuitStatus, { tone: PillTone; label: string }> = {
  takeover: { tone: 'urgent', label: 'Needs takeover' },
  approval: { tone: 'needs', label: 'Needs approval' },
  working: { tone: 'progress', label: 'Working' },
  solved: { tone: 'done', label: 'Solved' },
  paused: { tone: 'wait', label: 'Taken over' },
}

const textOfArgs = (args: unknown): string | null =>
  args && typeof args === 'object' && typeof (args as { text?: unknown }).text === 'string'
    ? (args as { text: string }).text
    : null

export function AgentControlView(props: AgentControlViewProps) {
  const { now, branches, switches } = props
  const counts = useMemo(() => circuitCounts(branches), [branches])
  const starters = useMemo(() => starterPromptsFor(branches), [branches])

  const [filter, setFilter] = useState<CircuitFilter>('all')
  const [flowPaused, setFlowPaused] = useState(false)
  const [switchesOpen, setSwitchesOpen] = useState(false)
  const [confirmStop, setConfirmStop] = useState(false)
  const [drawerMode, setDrawerMode] = useState<'case' | 'ask' | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [highlightedIds, setHighlightedIds] = useState<ReadonlySet<string>>(() => new Set())
  const [orbState, setOrbState] = useState<OrbState>('listen')
  const [orbPos, setOrbPos] = useState<{ x: number; y: number }>({ x: 520, y: 310 })
  const [orbPositioned, setOrbPositioned] = useState(false)
  const [hover, setHover] = useState<HoverSnapshot>({ branchId: null, clientX: 0, clientY: 0 })
  const [pulseSignal, setPulseSignal] = useState(0)
  const [steerText, setSteerText] = useState('')
  const [askText, setAskText] = useState('')
  const [askThinking, setAskThinking] = useState(false)
  const [askThread, setAskThread] = useState<AskMessage[]>([
    {
      id: 'welcome',
      role: 'supervisor',
      text: 'Watching every live and recent agent trace on the board. Ask which agents are stuck, what needs approval, or about any guest.',
    },
  ])

  const timer1 = useRef<number | null>(null)
  const timer2 = useRef<number | null>(null)
  const drawerBodyRef = useRef<HTMLDivElement>(null)

  const selectedBranch = useMemo(
    () => (selectedId ? branches.find((b) => b.id === selectedId) ?? null : null),
    [branches, selectedId],
  )
  const hoveredBranch = useMemo(
    () => (hover.branchId && !(drawerMode === 'case' && selectedId === hover.branchId) ? branches.find((b) => b.id === hover.branchId) ?? null : null),
    [branches, hover.branchId, drawerMode, selectedId],
  )

  const effectiveOrbState: OrbState = !switches.all || flowPaused ? 'idle' : orbState
  const activeLiveCount = counts.takeover + counts.approval + counts.working

  const closeDrawer = useCallback(() => {
    if (timer1.current) window.clearTimeout(timer1.current)
    if (timer2.current) window.clearTimeout(timer2.current)
    setAskThinking(false)
    setDrawerMode(null)
    setSelectedId(null)
    setHighlightedIds(new Set())
    setOrbState('listen')
  }, [])

  const openCase = useCallback((id: string) => {
    setSwitchesOpen(false)
    setConfirmStop(false)
    setDrawerMode('case')
    setSelectedId(id)
    setHighlightedIds(new Set())
    setOrbState('listen')
    setSteerText('')
    if (drawerBodyRef.current) drawerBodyRef.current.scrollTop = 0
  }, [])

  const openAsk = useCallback(() => {
    setSwitchesOpen(false)
    setConfirmStop(false)
    if (drawerMode === 'ask') {
      closeDrawer()
      return
    }
    setDrawerMode('ask')
    setSelectedId(null)
    setOrbState('listen')
  }, [drawerMode, closeDrawer])

  const submitAsk = useCallback(
    (question: string) => {
      const q = question.trim()
      if (!q) return
      if (timer1.current) window.clearTimeout(timer1.current)
      if (timer2.current) window.clearTimeout(timer2.current)
      setAskText('')
      setFilter('all')
      setAskThread((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text: q }])
      setAskThinking(true)
      setOrbState('think')
      setPulseSignal((n) => n + 1)

      const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
      timer1.current = window.setTimeout(() => {
        const reply = answerSupervisorQuestion(q, branches)
        setAskThinking(false)
        setAskThread((prev) => [...prev, { id: `s-${Date.now()}`, role: 'supervisor', text: reply.text, caseIds: reply.caseIds }])
        setHighlightedIds(new Set(reply.caseIds))
        setOrbState('speak')
        setPulseSignal((n) => n + 1)

        timer2.current = window.setTimeout(() => {
          setOrbState('listen')
        }, reduced ? 80 : 2400)
      }, reduced ? 40 : 520)
    },
    [branches],
  )

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSwitchesOpen(false)
        setConfirmStop(false)
        if (drawerMode) closeDrawer()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      if (timer1.current) window.clearTimeout(timer1.current)
      if (timer2.current) window.clearTimeout(timer2.current)
    }
  }, [drawerMode, closeDrawer])

  const handleOrbScreenChange = useCallback((pos: { x: number; y: number }) => {
    setOrbPos(pos)
    setOrbPositioned(true)
  }, [])

  const handleCanvasSelect = useCallback(
    (branchId: string | null) => {
      setSwitchesOpen(false)
      setConfirmStop(false)
      if (branchId) openCase(branchId)
      else if (drawerMode) closeDrawer()
    },
    [openCase, closeDrawer, drawerMode],
  )

  function handleSteerSubmit(e: FormEvent) {
    e.preventDefault()
    if (!selectedBranch || !steerText.trim() || !props.onTell) return
    props.onTell(selectedBranch.id, steerText.trim())
    setSteerText('')
    setPulseSignal((n) => n + 1)
  }

  function handleAskSubmit(e: FormEvent) {
    e.preventDefault()
    submitAsk(askText)
  }

  const hoverLeft = Math.max(14, Math.min((typeof window !== 'undefined' ? window.innerWidth : 1200) - (drawerMode ? 480 : 290), hover.clientX + 18))
  const hoverTop = Math.max(70, Math.min((typeof window !== 'undefined' ? window.innerHeight : 800) - 110, hover.clientY - 44))

  return (
    <div className={drawerMode ? 'agt-cb-stage is-drawer-open' : 'agt-cb-stage'}>
      <AgentCircuitCanvas
        branches={branches}
        filter={filter}
        selectedId={selectedId}
        highlightedIds={highlightedIds}
        flowPaused={flowPaused || !switches.all}
        pulseSignal={pulseSignal}
        onOrbScreenChange={handleOrbScreenChange}
        onHoverChange={setHover}
        onSelectBranch={handleCanvasSelect}
      />

      {/* Minimal Floating Zero-Legend Top Bar */}
      <header className="agt-cb-topbar">
        <div className="agt-cb-brand">
          <span className={switches.all ? 'agt-cb-brand-dot' : 'agt-cb-brand-dot is-off'} aria-hidden="true" />
          <Display size={20} as="h1">
            Agents
          </Display>
          <Mono size="sm" className="muted">
            {switches.all ? `${activeLiveCount} live · ${counts.solved} solved` : 'All paused'}
          </Mono>
        </div>

        <nav className="agt-cb-filters" aria-label="Filter agents by status">
          {(
            [
              ['all', 'All', counts.all, ''],
              ['takeover', 'Needs takeover', counts.takeover, 'agt-cb-ftakeover'],
              ['approval', 'Needs approval', counts.approval, 'agt-cb-fapproval'],
              ['working', 'Working', counts.working, ''],
              ['solved', 'Solved', counts.solved, ''],
            ] as const
          ).map(([id, label, count, extra]) => (
            <Chip
              key={id}
              shape="pill"
              size="sm"
              selected={filter === id}
              count={count}
              className={`agt-cb-fchip ${extra}`}
              onClick={() => {
                setFilter(id)
                setHighlightedIds(new Set())
              }}
            >
              {id === 'takeover' && <span className="agt-cb-pip agt-cb-pip-red" aria-hidden="true" />}
              {id === 'approval' && <span className="agt-cb-pip agt-cb-pip-green" aria-hidden="true" />}
              {label}
            </Chip>
          ))}
        </nav>

        <div className="agt-cb-actions">
          <Button
            size="sm"
            variant="ghost"
            className={flowPaused ? 'agt-cb-ctrl is-on' : 'agt-cb-ctrl'}
            onClick={() => setFlowPaused((v) => !v)}
          >
            {flowPaused ? 'Resume flow' : 'Pause flow'}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className={switchesOpen ? 'agt-cb-ctrl is-on' : 'agt-cb-ctrl'}
            onClick={() => {
              setSwitchesOpen((o) => !o)
              setConfirmStop(false)
            }}
          >
            Switches
          </Button>
        </div>
      </header>

      {props.error && (
        <Text role="alert" size="sm" className="agt-cb-error">
          {props.error}
        </Text>
      )}

      {/* Switches & Tool Controls Popover */}
      {switchesOpen && (
        <section className="agt-cb-popover" aria-label="Agent switches and tool controls">
          <div className="agt-cb-pop-sec">
            <div className="agt-cb-pop-row">
              <Mono size="sm" className="muted">
                Agents
              </Mono>
              <Button size="sm" variant="secondary" disabled={props.busy} onClick={() => props.onSwitch('all', !switches.all)}>
                {switches.all ? 'Pause all' : 'Resume all'}
              </Button>
            </div>
            {AGENTS.map((agent) => {
              const info = AGENT_LABEL[agent]
              const n =
                agent === 'guest_chat'
                  ? props.live.filter((l) => l.channel === 'chat').length
                  : agent === 'voice'
                    ? props.live.filter((l) => l.channel === 'voice').length
                    : null
              return (
                <div key={agent} className="agt-cb-pop-row">
                  <span className="adm-stack-2" style={{ flex: 1, minWidth: 0 }}>
                    <Text size="sm" style={{ fontWeight: 500 }}>
                      {info.name}
                    </Text>
                    <Text size="xs" tone="muted">
                      {info.does}
                      {n !== null ? ` · ${n} live` : ''}
                    </Text>
                  </span>
                  <Switch label={info.name} on={switches[agent]} disabled={props.busy} onChange={(on) => props.onSwitch(agent, on)} />
                </div>
              )
            })}
          </div>

          <div className="agt-cb-pop-sec">
            <div className="agt-cb-pop-row">
              <Mono size="sm" className="muted">
                What it may do
              </Mono>
              <Text size="xs" tone="muted">
                ask = held for you
              </Text>
            </div>
            {props.catalog.length === 0 ? (
              <Text size="xs" tone="muted">
                Loading tools…
              </Text>
            ) : (
              props.catalog.map((info) => (
                <ToolLimitRow
                  key={`${info.name}:${toolSettingOf(props.tools, info.name).maxPerStay}`}
                  info={info}
                  setting={toolSettingOf(props.tools, info.name)}
                  busy={props.busy}
                  onTool={props.onTool}
                />
              ))
            )}
          </div>

          <div className="agt-cb-pop-sec">
            {confirmStop ? (
              <div className="adm-stack-8" role="group" aria-label="Confirm Stop all">
                <Text size="sm">Hand all {props.live.length} live cases to people?</Text>
                <div className="adm-row-8">
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={props.busy}
                    onClick={() => {
                      setConfirmStop(false)
                      setSwitchesOpen(false)
                      props.onStopAll()
                    }}
                  >
                    Yes, stop all
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirmStop(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <Button size="sm" variant="danger" block disabled={props.busy} onClick={() => setConfirmStop(true)}>
                Stop all · hand to people
              </Button>
            )}
          </div>
        </section>
      )}

      {/* Central Arbio Helios WebGL2 Supervisor Orb (86px, no square chip box) */}
      <div
        className={`agt-cb-nexus${drawerMode === 'ask' ? ' is-active' : ''}${effectiveOrbState === 'think' ? ' is-thinking' : ''}`}
        style={orbPositioned ? { left: `${orbPos.x}px`, top: `${orbPos.y}px` } : { left: '52%', top: '40%' }}
      >
        <div className="agt-cb-aura" aria-hidden="true" />
        <OrbButton
          className="agt-cb-orb-btn"
          label="Ask Arbio about any active agent"
          pressed={drawerMode === 'ask'}
          state={effectiveOrbState}
          size={86}
          theme="dark"
          onClick={openAsk}
        />
        <span className="agt-cb-whisper" aria-hidden="true">
          Ask Arbio about any agent
        </span>
      </div>

      {/* Minimal Floating Glass Hover Preview */}
      {hoveredBranch && (
        <div
          className="agt-cb-hover"
          data-status={hoveredBranch.status}
          style={{ left: `${Math.round(hoverLeft)}px`, top: `${Math.round(hoverTop)}px` }}
          aria-hidden="true"
        >
          <div className="agt-cb-hover-top">
            <Text size="sm" style={{ fontWeight: 600 }}>
              {hoveredBranch.guest}
            </Text>
            <Pill tone={STATUS_LOOK[hoveredBranch.status].tone}>{STATUS_LOOK[hoveredBranch.status].label}</Pill>
          </div>
          <Text size="xs" tone="sec">
            {hoveredBranch.c.title}
          </Text>
          <div className="agt-cb-hover-foot">
            <Mono size="sm" className="muted">
              {hoveredBranch.unit || hoveredBranch.id}
            </Mono>
            <Mono size="sm" className="muted">
              {ago(hoveredBranch.c.created_at, now)}
            </Mono>
          </div>
        </div>
      )}

      {branches.length === 0 && (
        <div className="agt-cb-empty-hint">
          <Text size="xs" tone="sec">
            No active or recent agent traces right now — tap Helios to ask anything.
          </Text>
        </div>
      )}

      {/* Keyboard & Screen-Reader Accessible Live Branches List */}
      <ul className="ui-vh" aria-label="Live cases">
        {branches.map((b) => (
          <li key={b.id}>
            <Button size="sm" onClick={() => openCase(b.id)}>
              {b.guest} · {b.c.title} · {STATUS_LOOK[b.status].label}
            </Button>
          </li>
        ))}
      </ul>

      {/* Slide-Over Right Drawer (Closed by Default; Two Modes: Case Inspector & Ask Arbio) */}
      <aside
        className={drawerMode ? 'agt-cb-drawer is-open' : 'agt-cb-drawer'}
        aria-label={drawerMode === 'ask' ? 'Ask Arbio supervisor' : 'Case inspector'}
        aria-hidden={!drawerMode}
      >
        {drawerMode === 'case' && selectedBranch && (
          <>
            <div className="agt-cb-drawer-head">
              <Orb
                state={selectedBranch.status === 'paused' || selectedBranch.status === 'solved' ? 'idle' : selectedBranch.status === 'takeover' ? 'think' : 'listen'}
                size={34}
                theme="dark"
              />
              <div className="adm-stack-4" style={{ flex: 1, minWidth: 0 }}>
                <div className="adm-row-8 adm-wrap">
                  <Display size={20} as="h2">
                    {selectedBranch.guest}
                  </Display>
                  <Pill tone={STATUS_LOOK[selectedBranch.status].tone}>{STATUS_LOOK[selectedBranch.status].label}</Pill>
                </div>
                <Mono size="sm" className="muted">
                  {selectedBranch.id}
                  {selectedBranch.unit ? ` · ${selectedBranch.unit}` : ''} · {ago(selectedBranch.c.created_at, now)}
                </Mono>
              </div>
              <Button size="sm" variant="ghost" icon={<Icon name="close" size={14} />} label="Close panel" onClick={closeDrawer} />
            </div>

            <div className="agt-cb-drawer-body" ref={drawerBodyRef}>
              <div className="agt-cb-meta">
                <div className="agt-cb-meta-cell">
                  <Mono size="sm" className="muted">
                    Unit
                  </Mono>
                  <Text size="xs">{selectedBranch.unit || 'Unassigned'}</Text>
                </div>
                <div className="agt-cb-meta-cell">
                  <Mono size="sm" className="muted">
                    Booking
                  </Mono>
                  <Text size="xs">{selectedBranch.stay?.bookingCode ?? selectedBranch.c.reservation_resource_id ?? '—'}</Text>
                </div>
                <div className="agt-cb-meta-cell">
                  <Mono size="sm" className="muted">
                    Channel
                  </Mono>
                  <Text size="xs">
                    {selectedBranch.channel === 'voice' ? 'Voice' : 'Chat'} · {LEVELS[selectedBranch.c.agent_level ?? 'balanced'].label}
                  </Text>
                </div>
                <div className="agt-cb-meta-cell">
                  <Mono size="sm" className="muted">
                    Case
                  </Mono>
                  <Text size="xs">{selectedBranch.c.title}</Text>
                </div>
              </div>

              <div
                className={
                  selectedBranch.status === 'takeover'
                    ? 'agt-cb-callout is-takeover'
                    : selectedBranch.status === 'approval'
                      ? 'agt-cb-callout is-approval'
                      : 'agt-cb-callout'
                }
              >
                <Mono size="sm" className="muted">
                  {selectedBranch.status === 'takeover'
                    ? "Why agent couldn't solve alone"
                    : selectedBranch.status === 'approval'
                      ? 'Waiting for your approval'
                      : selectedBranch.status === 'solved'
                        ? 'Resolution'
                        : selectedBranch.status === 'paused'
                          ? 'Human takeover / paused'
                          : 'What the agent is doing'}
                </Mono>
                <Text size="sm">{selectedBranch.summary}</Text>
              </div>

              {selectedBranch.held.map((h) => {
                const draftText = textOfArgs(h.args)
                return (
                  <div key={h.id} className="agt-cb-held">
                    <Mono size="sm" style={{ color: 'var(--color-brand)' }}>
                      Held next action · {h.tool}
                    </Mono>
                    <Text size="sm" style={{ fontWeight: 500 }}>
                      {describeCall(h.tool, h.args)}
                    </Text>
                    {draftText && <div className="agt-cb-held-draft">“{draftText}”</div>}
                    <Text size="xs" tone="sec">
                      {h.why}
                    </Text>
                    <Button
                      size="sm"
                      variant="brand"
                      block
                      disabled={props.busy}
                      aria-label={`Approve ${h.tool} for ${selectedBranch.guest}`}
                      onClick={() => {
                        props.onApprove(h.id)
                        setPulseSignal((n) => n + 1)
                      }}
                    >
                      Approve &amp; send
                    </Button>
                  </div>
                )
              })}

              {props.renderCaseThread ? (
                props.renderCaseThread(selectedBranch)
              ) : (
                <Text size="xs" tone="muted">
                  Open the full session view for live transcript and tool trace.
                </Text>
              )}
            </div>

            <div className="agt-cb-drawer-foot">
              {props.onTell && selectedBranch.status !== 'solved' && (
                <form className="agt-cb-steer" onSubmit={handleSteerSubmit}>
                  <Input
                    label="Steer this agent"
                    hideLabel
                    size="sm"
                    placeholder="Steer agent (e.g. offer late checkout instead)…"
                    value={steerText}
                    onChange={(e) => setSteerText(e.target.value)}
                    style={{ flex: 1 }}
                  />
                  <Button type="submit" size="sm" variant="primary" disabled={props.busy || !steerText.trim()}>
                    Steer
                  </Button>
                </form>
              )}
              <div className="adm-row-8">
                {selectedBranch.c.agent_paused_at ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={props.busy}
                    aria-label={`Resume the agent for ${selectedBranch.guest}`}
                    onClick={() => props.onResume(selectedBranch.id)}
                  >
                    Resume agent
                  </Button>
                ) : (
                  selectedBranch.status !== 'solved' &&
                  selectedBranch.c.taken_over_by_id === null && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={props.busy}
                      aria-label={`Pause the agent for ${selectedBranch.guest}`}
                      onClick={() => props.onPause(selectedBranch.id)}
                    >
                      Pause
                    </Button>
                  )
                )}
                {selectedBranch.c.taken_over_by_id === null && selectedBranch.status !== 'solved' ? (
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={props.busy}
                    style={{ flex: 1 }}
                    aria-label={`Stop and take over ${selectedBranch.guest}`}
                    onClick={() => props.onTakeOver(selectedBranch.id)}
                  >
                    I will take over this issue
                  </Button>
                ) : (
                  <ButtonLink size="sm" to={`/admin/cases/${selectedBranch.id}`} style={{ flex: 1 }}>
                    Open full case
                  </ButtonLink>
                )}
              </div>
            </div>
          </>
        )}

        {drawerMode === 'ask' && (
          <>
            <div className="agt-cb-drawer-head">
              <Orb state={effectiveOrbState} size={34} theme="dark" />
              <div className="adm-stack-4" style={{ flex: 1, minWidth: 0 }}>
                <div className="adm-row-8 adm-wrap">
                  <Display size={20} as="h2">
                    Ask Arbio
                  </Display>
                  <Pill tone="progress">
                    {effectiveOrbState === 'think' ? 'Thinking' : effectiveOrbState === 'speak' ? 'Speaking' : effectiveOrbState === 'idle' ? 'Idle' : 'Listening'}
                  </Pill>
                </div>
                <Mono size="sm" className="muted">
                  Helios supervisor · watching {branches.length} branch{branches.length === 1 ? '' : 'es'}
                </Mono>
              </div>
              <Button size="sm" variant="ghost" icon={<Icon name="close" size={14} />} label="Close panel" onClick={closeDrawer} />
            </div>

            <div className="agt-cb-drawer-body">
              {highlightedIds.size > 0 && (
                <div className="agt-cb-hl-bar">
                  <Text size="xs">
                    Illuminating {highlightedIds.size} referenced branch{highlightedIds.size > 1 ? 'es' : ''}
                  </Text>
                  <Button size="sm" variant="ghost" onClick={() => setHighlightedIds(new Set())}>
                    Clear
                  </Button>
                </div>
              )}

              <div className="agt-cb-starters">
                {starters.map((prompt) => (
                  <Button key={prompt} size="sm" variant="ghost" className="agt-cb-starter" onClick={() => submitAsk(prompt)}>
                    {prompt}
                  </Button>
                ))}
              </div>

              <div className="adm-stack-10">
                {askThread.map((msg) => (
                  <div key={msg.id} className={msg.role === 'user' ? 'agt-cb-ask-msg is-user' : 'agt-cb-ask-msg is-sup'}>
                    <Text size="sm">{msg.text}</Text>
                    {msg.caseIds && msg.caseIds.length > 0 && (
                      <div className="agt-cb-jump-row">
                        {msg.caseIds.map((cid) => {
                          const target = branches.find((b) => b.id === cid)
                          if (!target) return null
                          return (
                            <Button
                              key={cid}
                              size="sm"
                              variant={target.status === 'takeover' ? 'danger' : 'secondary'}
                              onClick={() => openCase(cid)}
                            >
                              {target.guest} ↗
                            </Button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                ))}
                {askThinking && (
                  <Mono size="sm" style={{ color: 'var(--color-brand)' }}>
                    Scanning live agent traces…
                  </Mono>
                )}
              </div>
            </div>

            <div className="agt-cb-drawer-foot">
              <form className="agt-cb-steer" onSubmit={handleAskSubmit}>
                <Input
                  label="Ask Arbio about any agent"
                  hideLabel
                  size="sm"
                  placeholder="Ask about any agent, guest, or unit…"
                  value={askText}
                  onChange={(e) => setAskText(e.target.value)}
                  style={{ flex: 1 }}
                />
                <Button type="submit" size="sm" variant="brand" disabled={!askText.trim()}>
                  Ask
                </Button>
              </form>
            </div>
          </>
        )}
      </aside>
    </div>
  )
}

/** Live conversation & tool-call timeline rendered inside the Case Inspector drawer. */
export function CircuitCaseTimeline({ items, loading }: { items: readonly SessionItem[]; loading: boolean }) {
  return (
    <div className="agt-cb-timeline">
      <Mono size="sm" className="muted">
        Conversation &amp; tool calls
      </Mono>
      {loading && items.length === 0 && (
        <Text size="xs" tone="muted">
          Loading live trace…
        </Text>
      )}
      {!loading && items.length === 0 && (
        <Text size="xs" tone="muted">
          No messages or tool calls logged yet.
        </Text>
      )}
      {items.map((item) => {
        if (item.type === 'line') {
          return (
            <SysLine key={item.key}>
              {clockTime(item.at)} · {item.summary}
            </SysLine>
          )
        }
        if (item.type === 'call') {
          const fail = item.status === 'refused' || item.status === 'stopped'
          return (
            <div key={item.key} className={fail ? 'agt-cb-tool-row is-fail' : 'agt-cb-tool-row'}>
              <span className="agt-cb-tool-dot" aria-hidden="true">
                {fail ? '!' : '✓'}
              </span>
              <div className="adm-stack-2" style={{ flex: 1, minWidth: 0 }}>
                <div className="agt-cb-hover-top">
                  <Mono size="sm">{item.tool ?? 'agent'}</Mono>
                  <Mono size="sm" className="muted">
                    {clockTime(item.at)}
                  </Mono>
                </div>
                <Text size="xs" tone="sec">
                  {item.summary}
                </Text>
              </div>
            </div>
          )
        }
        const ours = item.from !== 'guest'
        return (
          <div key={item.key} className="adm-msg" style={{ alignItems: ours ? 'flex-end' : 'flex-start' }}>
            <Text size="xs" tone="muted">
              {item.author} · {clockTime(item.at)}
            </Text>
            <Bubble from={item.from === 'guest' ? 'guest' : item.from === 'agent' ? 'agent' : 'human'}>{item.body}</Bubble>
          </div>
        )
      })}
    </div>
  )
}

const firstSentence = (text: string) => text.split(/(?<=\.)\s/)[0]

function ToolLimitRow({
  info,
  setting,
  busy,
  onTool,
}: {
  info: AgentToolInfo
  setting: { mode: ToolMode; maxPerStay: number | null }
  busy: boolean
  onTool: AgentControlViewProps['onTool']
}) {
  const [limit, setLimit] = useState(setting.maxPerStay === null ? '' : String(setting.maxPerStay))
  const saved = setting.maxPerStay === null ? '' : String(setting.maxPerStay)
  const valid = limit === '' || (/^\d{1,3}$/.test(limit) && Number(limit) <= 100)
  const saveLimit = () => {
    if (!valid || limit === saved) return
    onTool(info.name, setting.mode, limit === '' ? null : Number(limit))
  }
  const modes = [
    { value: 'on', label: 'On' },
    ...(info.mayAsk ? [{ value: 'ask', label: 'Ask' }] : []),
    ...(info.alwaysOn ? [] : [{ value: 'off', label: 'Off' }]),
  ] as { value: ToolMode; label: string }[]

  return (
    <div className="agt-cb-pop-tool">
      <span className="adm-stack-2" style={{ flex: '1 1 150px', minWidth: 0 }}>
        <Mono size="sm">{info.name}</Mono>
        <Text size="xs" tone="muted">
          {firstSentence(info.description)}
        </Text>
      </span>
      {modes.length > 1 && (
        <SegmentedToggle<ToolMode>
          label={`${info.name} may`}
          size="sm"
          value={setting.mode}
          options={modes}
          onChange={(mode) => !busy && mode !== setting.mode && onTool(info.name, mode, setting.maxPerStay)}
        />
      )}
      {!info.alwaysOn && (
        <Input
          label={`${info.name} max per stay`}
          hideLabel
          size="sm"
          inputMode="numeric"
          placeholder="limit"
          className="agt-limit"
          value={limit}
          error={valid ? undefined : '0–100'}
          onChange={(e) => setLimit(e.target.value.trim())}
          onBlur={saveLimit}
          onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => e.key === 'Enter' && saveLimit()}
        />
      )}
    </div>
  )
}
