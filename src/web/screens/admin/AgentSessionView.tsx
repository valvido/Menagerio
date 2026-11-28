// Watching one case (design/screens/Agent-Session): the chat and every call
// of the agent in order, what it holds for you and why, and the controls:
// pause, undo what can be undone, stop and take over, tell it what to do
// instead, and its level. Takes props and reaches no module, so it can be
// rendered alone; AgentSessionScreen wires it.
import { useRef, useState, type FormEvent, type ReactNode, type Ref } from 'react'
import { describeCall, type Undoable } from '../../../domain/agents'
import { AGENT_LEVELS, LEVELS, type AgentLevel } from '../../../domain/workflows'
import { Attn, Bubble, Button, ButtonLink, Card, Display, Input, Mono, Orb, Panel, Pill, SegmentedToggle, SysLine, Text, TextArea, TextLink, type PillTone } from '../../ui'
import type { HeldRow, SessionItem } from './logic/agents'
import type { CaseRow } from './logic/cases'
import { ago, clockTime } from './logic/time'

export type LimitUse = { tool: string; used: number; max: number }

export type AgentSessionViewProps = {
  c: CaseRow
  guest: string
  unit: string
  channel: 'chat' | 'voice'
  now: Date
  /** Who holds the conversation: the agent, you, or another colleague (by name). */
  holder: 'agent' | 'me' | string
  /** Why the agent may not act here right now (paused, switched off), or null. */
  off: string | null
  items: SessionItem[]
  held: HeldRow[]
  undoable: Undoable | null
  /** Why it is doing this: the rule it follows, the handover note, what colleagues told it. */
  why: string[]
  limits: LimitUse[]
  sent: { messages: number; jobs: string[] }
  /** The workflow run card, when the case follows one. */
  workflow?: ReactNode
  busy: boolean
  error: string | null
  onPause(): void
  onResume(): void
  onUndo(): void
  onTakeOver(): void
  onApprove(actionId: string, args?: Record<string, unknown>): void
  onTell(text: string, insteadOf?: string): void
  onLevel(level: AgentLevel): void
}

const CALL_TONE: Record<Extract<SessionItem, { type: 'call' }>['status'], PillTone> = { done: 'done', undone: 'wait', refused: 'urgent', suggested: 'agent', stopped: 'urgent' }

export function AgentSessionView(props: AgentSessionViewProps) {
  const { c, held, undoable } = props
  const [insteadOf, setInsteadOf] = useState<HeldRow | null>(null)
  const tellRef = useRef<HTMLInputElement>(null)
  const level = c.agent_level ?? 'balanced'
  const paused = c.agent_paused_at !== null
  const status = held.length ? { tone: 'needs' as const, label: 'Needs approval' } : props.off ? { tone: 'wait' as const, label: paused ? 'Paused' : 'Agent off' } : { tone: 'progress' as const, label: 'Working' }

  return (
    <div className="agt-session">
      <header className="agt-session-head">
        <div className="adm-stack-4" style={{ flex: 1, minWidth: 240 }}>
          <TextLink to="/admin/agents">Agents ›</TextLink>
          <div className="adm-row-8 adm-wrap">
            <Display size={32} as="h1">
              {props.guest} · {c.title}
            </Display>
            <Pill tone={status.tone}>{status.label}</Pill>
          </div>
          <Text size="xs" tone="muted">
            {c.id}
            {props.unit ? ` · ${props.unit}` : ''} · {props.channel} · {LEVELS[level].label} · {ago(c.created_at, props.now)}
          </Text>
        </div>
        <div className="adm-row-8 adm-wrap">
          {paused ? (
            <Button disabled={props.busy} onClick={props.onResume}>
              Resume
            </Button>
          ) : (
            <Button disabled={props.busy} onClick={props.onPause}>
              Pause
            </Button>
          )}
          {undoable && (
            <Button disabled={props.busy} onClick={props.onUndo} label={`Undo last action: ${undoable.summary}`}>
              Undo · cancel {undoable.jobId}
            </Button>
          )}
          {props.holder === 'agent' ? (
            <Button variant="danger" disabled={props.busy} onClick={props.onTakeOver}>
              Stop · I take over
            </Button>
          ) : (
            <ButtonLink to={`/admin/cases/${c.id}`}>{props.holder === 'me' ? 'You hold the conversation · open the case' : `${props.holder} holds the conversation`}</ButtonLink>
          )}
        </div>
      </header>

      {props.error && (
        <Text role="alert" size="sm" className="ui-error">
          {props.error}
        </Text>
      )}
      {props.off && (
        <Text size="sm" tone="sec" role="status">
          {props.off}: the agent does not act here; anything new goes to a person.
        </Text>
      )}

      <div className="agt-session-body">
        <section aria-labelledby="agt-did" className="agt-session-main">
          <div className="adm-section-head">
            <Display size={24} id="agt-did">
              What it did
            </Display>
            <Text size="xs" tone="muted">
              chat and every tool call, live
            </Text>
          </div>
          <Panel className="agt-thread">
            {props.items.length === 0 && <Text tone="sec">Nothing yet.</Text>}
            <ol className="adm-plain adm-stack-12" aria-label="Chat and tool calls">
              {props.items.map((item) => (
                <li key={item.key}>
                  <Item item={item} />
                </li>
              ))}
            </ol>
            {held.map((h) => (
              <HeldCard
                key={h.id}
                h={h}
                busy={props.busy}
                onApprove={props.onApprove}
                onInstead={() => {
                  setInsteadOf(h)
                  tellRef.current?.focus()
                }}
              />
            ))}
          </Panel>
          <TellBox
            inputRef={tellRef}
            busy={props.busy}
            insteadOf={insteadOf}
            onClear={() => setInsteadOf(null)}
            onTell={(text) => {
              props.onTell(text, insteadOf?.id)
              setInsteadOf(null)
            }}
          />
        </section>

        <aside aria-label="About this case" className="agt-session-side">
          <Card className="agt-card">
            <Mono size="sm" className="muted">
              Why it is doing this
            </Mono>
            {props.why.length ? (
              props.why.map((w, i) => (
                <Text key={i} size="sm">
                  {w}
                </Text>
              ))
            ) : (
              <Text size="sm" tone="sec">
                No Playbook rule yet: the agent works the case freely.
              </Text>
            )}
          </Card>
          <Card className="agt-card">
            <Mono size="sm" className="muted">
              Limits used on this stay
            </Mono>
            {props.limits.map((l) => (
              <div key={l.tool} className="adm-between">
                <Text size="sm" tone="sec">
                  {l.tool}
                </Text>
                <Text size="sm">
                  {l.used} of {l.max}
                </Text>
              </div>
            ))}
            <div className="adm-between">
              <Text size="sm" tone="sec">
                Messages sent
              </Text>
              <Text size="sm">{props.sent.messages}</Text>
            </div>
            <div className="adm-between">
              <Text size="sm" tone="sec">
                Jobs opened
              </Text>
              <Text size="sm">{props.sent.jobs.length ? `${props.sent.jobs.length} · ${props.sent.jobs.join(', ')}` : '0'}</Text>
            </div>
          </Card>
          {props.workflow}
          <Card className="agt-card">
            <Mono size="sm" className="muted">
              Agent level for this case
            </Mono>
            <SegmentedToggle<AgentLevel>
              label="Agent level for this case"
              size="sm"
              value={level}
              options={AGENT_LEVELS.map((l) => ({ value: l, label: LEVELS[l].label }))}
              onChange={(l) => !props.busy && l !== level && props.onLevel(l)}
            />
            <Text size="xs" tone="muted">
              Careful = thinks longer and asks before every message.
            </Text>
          </Card>
        </aside>
      </div>
    </div>
  )
}

function Item({ item }: { item: SessionItem }) {
  if (item.type === 'line') {
    return (
      <SysLine>
        {clockTime(item.at)} · {item.summary}
      </SysLine>
    )
  }
  if (item.type === 'call') {
    return (
      <div className="agt-call">
        <Mono size="sm" className="muted">
          {clockTime(item.at)}
        </Mono>
        <Mono>{item.tool ?? 'agent'}</Mono>
        <Text size="sm" tone="sec" style={{ flex: 1 }}>
          {item.summary}
        </Text>
        <Pill tone={CALL_TONE[item.status]}>{item.status}</Pill>
      </div>
    )
  }
  const ours = item.from !== 'guest'
  return (
    <div className="adm-msg" style={{ alignItems: ours ? 'flex-end' : 'flex-start' }}>
      <Text size="xs" tone="muted">
        {item.author} · {clockTime(item.at)}
      </Text>
      <Bubble from={item.from === 'guest' ? 'guest' : item.from === 'agent' ? 'agent' : 'human'}>{item.body}</Bubble>
    </div>
  )
}

/** A held message's text; null for any other call, whose arguments are edited as JSON. */
const textOf = (args: unknown): string | null =>
  args && typeof args === 'object' && Object.keys(args).length === 1 && typeof (args as { text?: unknown }).text === 'string' ? (args as { text: string }).text : null

function HeldCard({ h, busy, onApprove, onInstead }: { h: HeldRow; busy: boolean; onApprove: AgentSessionViewProps['onApprove']; onInstead(): void }) {
  const [editing, setEditing] = useState(false)
  const text = textOf(h.args)
  const asText = text !== null
  const [draft, setDraft] = useState(text ?? JSON.stringify(h.args, null, 2))
  const [problem, setProblem] = useState<string | null>(null)

  function approveEdited() {
    if (asText) return onApprove(h.id, { text: draft })
    try {
      const args = JSON.parse(draft) as unknown
      if (!args || typeof args !== 'object' || Array.isArray(args)) return setProblem('The arguments must be one JSON object.')
      setProblem(null)
      onApprove(h.id, args as Record<string, unknown>)
    } catch {
      setProblem('That is not valid JSON.')
    }
  }

  return (
    <Attn className="agt-held" aria-label={`Held for you: ${h.tool}`}>
      <div className="adm-row-8">
        <Orb state="think" size={28} />
        <span className="adm-stack-2">
          <Mono size="sm" className="muted">
            Wants to do next · held for you
          </Mono>
          <Text size="sm" style={{ fontWeight: 500 }}>
            {describeCall(h.tool, h.args)}
          </Text>
        </span>
      </div>
      {asText && !editing && <Bubble from="agent">{text}</Bubble>}
      <Text size="sm" tone="sec">
        Held because {h.why.charAt(0).toLowerCase() + h.why.slice(1)}.
      </Text>
      {editing &&
        (asText ? (
          <TextArea label="Message" rows={4} value={draft} onChange={(e) => setDraft(e.target.value)} />
        ) : (
          <TextArea label={`${h.tool} arguments (JSON)`} rows={6} value={draft} error={problem ?? undefined} onChange={(e) => setDraft(e.target.value)} />
        ))}
      <div className="adm-row-8 adm-wrap">
        {editing ? (
          <>
            <Button variant="brand" disabled={busy || !draft.trim()} onClick={approveEdited}>
              Approve with changes
            </Button>
            <Button variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </>
        ) : (
          <>
            <Button variant="brand" disabled={busy} onClick={() => onApprove(h.id)}>
              {h.tool === 'reply' ? 'Approve and send' : 'Approve'}
            </Button>
            <Button disabled={busy} onClick={() => setEditing(true)}>
              {asText ? 'Edit message' : 'Edit'}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={onInstead}>
              Do something else
            </Button>
          </>
        )}
      </div>
    </Attn>
  )
}

function TellBox({ inputRef, busy, insteadOf, onClear, onTell }: { inputRef: Ref<HTMLInputElement>; busy: boolean; insteadOf: HeldRow | null; onClear(): void; onTell(text: string): void }) {
  const [text, setText] = useState('')
  function submit(e: FormEvent) {
    e.preventDefault()
    if (!text.trim()) return
    onTell(text.trim())
    setText('')
  }
  return (
    <form className="agt-tell" onSubmit={submit}>
      {insteadOf && (
        <div className="adm-row-8 adm-wrap">
          <Text size="sm" tone="sec">
            Instead of: {describeCall(insteadOf.tool, insteadOf.args)}
          </Text>
          <Button size="sm" variant="ghost" onClick={onClear}>
            Keep it
          </Button>
        </div>
      )}
      <div className="agt-tell-row">
        <Input
          ref={inputRef}
          label="Tell the agent"
          placeholder="Tell the agent what to do instead, e.g. “offer a late check-out, no voucher”"
          value={text}
          maxLength={1000}
          onChange={(e) => setText(e.target.value)}
          style={{ flex: 1 }}
        />
        <Button type="submit" variant="primary" disabled={busy || !text.trim()}>
          Send to agent
        </Button>
      </div>
    </form>
  )
}
