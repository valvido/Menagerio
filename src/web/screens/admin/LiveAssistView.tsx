// Live assist (design/screens/Admin-Assist): the call on the left, the
// copilot on the right. Takes props and reaches no module, so it can be
// rendered alone; LiveAssistScreen wires it to the calls and the server.
import { useState, type FormEvent } from 'react'
import { teamLabel } from '../../../domain/teams'
import { Attn, Avatar, Button, Card, Display, Input, Inverse, Mono, Orb, Panel, Pill, Tag, Text, TextLink } from '../../ui'
import type { LineState } from '../../line'
import type { Assist } from './callsApi'
import { languageLine, languageName, type CallRow, type TranscriptLine } from './logic/calls'

export type LiveAssistViewProps = {
  call: CallRow
  guest: { name: string; unitName: string; bookingCode: string } | null
  /** You answered this call. */
  mine: boolean
  /** Another colleague is on it. */
  holderName: string | null
  lines: TranscriptLine[]
  /** What your mic heard of the turn you are saying. */
  heard: string
  /** How long the call has run, e.g. "4:18". */
  length: string
  assist: Assist | null
  /** The agent's summary of the call so far, when it has one. */
  summarySoFar?: string | null
  /** Say next as shown: the agent's draft, maybe made shorter. */
  sayNext: string | null
  mic: 'off' | 'on' | 'unavailable'
  busy: boolean
  error: string | null
  onAnswer(): void
  onSay(text: string): void
  onSayNext(): void
  onShorter(): void
  onOpenJob(proposalId: string): void
  onEnd(handBack: boolean): void
  onMic(): void
  /** How the guest hears this colleague, while the call is theirs and live. */
  line?: CallLine | null
}

/** direct: voice to voice. relayed: translated, in the agent's voice. */
export type CallLine = {
  mode: 'direct' | 'relayed'
  state: LineState | 'off'
  muted: boolean
  level: () => number
  /** This browser can make a direct call. */
  canDirect: boolean
  onSwitch(mode: 'direct' | 'relayed'): void
  onMute(): void
}

const LINE_STATE: Record<LineState | 'off', string> = {
  off: 'Connecting…',
  waiting: 'Waiting for the guest’s screen',
  connecting: 'Connecting…',
  connected: 'Connected',
  no_mic: 'Your microphone is off',
}

export function LiveAssistView(props: LiveAssistViewProps) {
  const { call, guest, mine } = props
  const name = guest?.name ?? 'The guest'
  return (
    <div className="adm-assist">
      <section aria-label="Call" className="adm-assist-call">
        <Inverse as="header" className="adm-assist-head">
          <Avatar name={name} size="lg" />
          <span className="adm-stack-2" style={{ flex: 1, minWidth: 200 }}>
            <Display size={24} as="h1">
              {name}
            </Display>
            <Text size="sm" tone="muted">
              {[guest?.unitName, guest?.bookingCode, languageLine(call.guest_language)].filter(Boolean).join(' · ')}
            </Text>
          </span>
          {call.status === 'live' && (
            <Mono aria-label="Call length" role="timer">
              {props.length}
            </Mono>
          )}
          {call.status === 'ringing' && (
            <Button variant="brand" disabled={props.busy} onClick={props.onAnswer}>
              Answer
            </Button>
          )}
          {mine && call.status === 'live' && <EndCall busy={props.busy} onEnd={props.onEnd} mic={props.mic} onMic={props.onMic} line={props.line ?? null} />}
        </Inverse>

        {props.line && <LineBar line={props.line} guestFirstName={name.split(/\s+/)[0] ?? 'The guest'} language={call.guest_language} busy={props.busy} />}

        <Card className="adm-assist-transcript">
          <div className="adm-between">
            <Mono size="sm" className="muted">
              Live transcript
            </Mono>
            <Text size="xs" tone="muted" role="status">
              {call.status === 'ringing'
                ? `${name.split(/\s+/)[0]} is calling and asked for a person`
                : call.status === 'ended'
                  ? 'The call ended'
                  : props.holderName
                    ? `${props.holderName} is on this call`
                    : 'You are on the call'}
            </Text>
          </div>
          <ol aria-label="Transcript" className="adm-plain adm-stack-12">
            {props.lines.map((l) => (
              <li key={l.id} className="adm-assist-line">
                <Text size="sm" tone={l.mine ? 'default' : 'sec'} style={{ fontWeight: 500 }}>
                  {l.who}
                </Text>
                <span className="adm-stack-2">
                  <span className="adm-assist-words">{l.translating ? `${l.text} (translating…)` : l.text}</span>
                  {l.original && (
                    <Text size="xs" tone="muted" lang={call.guest_language}>
                      {l.original}
                    </Text>
                  )}
                </span>
              </li>
            ))}
            {props.heard && (
              <li className="adm-assist-line">
                <Text size="sm" tone="muted">
                  You
                </Text>
                <span className="adm-assist-words muted">{props.heard}</span>
              </li>
            )}
          </ol>
          {props.assist && props.assist.tags.length > 0 && (
            <ul aria-label="Tags" className="adm-plain adm-row-8 adm-wrap" style={{ marginTop: 'auto' }}>
              {props.assist.tags.map((t) => (
                <li key={t}>{/frustrat/i.test(t) ? <Pill tone="urgent">{t}</Pill> : <Tag>{t}</Tag>}</li>
              ))}
            </ul>
          )}
          {/* On a direct call the guest hears you: nothing typed is read out to them. */}
          {mine && call.status === 'live' && props.line?.mode !== 'direct' && <SayYourself busy={props.busy} onSay={props.onSay} />}
          {props.error && (
            <Text size="sm" role="alert" className="ui-error">
              {props.error}
            </Text>
          )}
          {call.status === 'ended' && (
            <span className="adm-stack-4">
              {call.summary && <Text size="sm">{call.summary}</Text>}
              <TextLink to={`/admin/cases/${call.case_id}`}>Open the case</TextLink>
            </span>
          )}
        </Card>
      </section>

      <Copilot {...props} />
    </div>
  )
}

function EndCall({ busy, onEnd, mic, onMic, line }: Pick<LiveAssistViewProps, 'busy' | 'onEnd' | 'mic' | 'onMic'> & { line: CallLine | null }) {
  const direct = line?.mode === 'direct'
  return (
    <span className="adm-row-8 adm-wrap">
      {direct ? (
        <Button size="sm" variant="ghost" aria-pressed={line.muted} onClick={line.onMute}>
          {line.muted ? 'Unmute' : 'Mute'}
        </Button>
      ) : (
        <Button size="sm" variant="ghost" disabled={mic === 'unavailable'} aria-pressed={mic === 'on'} onClick={onMic}>
          {mic === 'on' ? 'Mute' : mic === 'unavailable' ? 'No mic' : 'Unmute'}
        </Button>
      )}
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => onEnd(false)}>
        End, keep the case
      </Button>
      <Button variant="danger" disabled={busy} onClick={() => onEnd(true)}>
        End call
      </Button>
    </span>
  )
}

/**
 * How the guest hears you, and the switch. Voice to voice: your own voice,
 * browser to browser. Translated: your words, transcribed and translated,
 * spoken by the agent in the guest's language.
 */
function LineBar({ line, guestFirstName, language, busy }: { line: CallLine; guestFirstName: string; language: string; busy: boolean }) {
  const direct = line.mode === 'direct'
  const connected = direct && line.state === 'connected'
  return (
    <section aria-label="How the guest hears you" className="adm-line" data-mode={line.mode} data-connected={connected || undefined}>
      <span className="adm-line-dot" aria-hidden="true" />
      <span className="adm-stack-2" style={{ flex: 1, minWidth: 220 }}>
        <Text size="sm" style={{ fontWeight: 600 }}>
          {direct ? `Voice to voice · ${LINE_STATE[line.state]}` : `Translated · ${languageName(language)}`}
        </Text>
        <Text size="xs" tone="sec" role="status">
          {direct
            ? `${guestFirstName} hears your own voice. The copilot still follows the call.`
            : `${guestFirstName} hears your words in the agent’s voice, translated.`}
        </Text>
      </span>
      {line.canDirect && (
        <Button size="sm" disabled={busy} onClick={() => line.onSwitch(direct ? 'relayed' : 'direct')}>
          {direct ? 'Translate for me' : 'Talk directly'}
        </Button>
      )}
    </section>
  )
}

/** For a colleague without a mic, or to correct what it heard: say a line by typing it. */
function SayYourself({ busy, onSay }: { busy: boolean; onSay(text: string): void }) {
  const [text, setText] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    onSay(text.trim())
    setText('')
  }
  return (
    <form onSubmit={submit} className="adm-row-8">
      <Input label="What you say" value={text} onChange={(e) => setText(e.target.value)} style={{ flex: 1 }} />
      <Button type="submit" disabled={busy || !text.trim()}>
        Say
      </Button>
    </form>
  )
}

function Copilot(props: LiveAssistViewProps) {
  const { assist, mine, call } = props
  const live = mine && call.status === 'live'
  return (
    <aside aria-label="Copilot" className="adm-assist-side">
      <div className="adm-row-8" style={{ padding: '4px 4px 8px' }}>
        <Orb state={call.status === 'live' ? 'listen' : 'idle'} size={32} />
        <Display size={24} as="h2" style={{ flex: 1 }}>
          Copilot
        </Display>
        <Mono size="sm" className="muted">
          {call.status === 'live' ? 'Listening' : call.status === 'ringing' ? 'Waiting' : 'Done'}
        </Mono>
      </div>

      {props.summarySoFar && (
        <Card as="section" aria-label="Summary so far" className="adm-assist-block">
          <Mono size="sm" className="muted">
            Summary so far
          </Mono>
          <Text size="sm">{props.summarySoFar}</Text>
        </Card>
      )}

      {props.sayNext && (
        <Attn as="section" aria-label="Say next" className="adm-assist-block">
          <Mono size="sm" className="muted">
            Say next
          </Mono>
          <p className="disp adm-assist-say">“{props.sayNext}”</p>
          {live && props.line?.mode === 'direct' && (
            <Text size="xs" tone="sec">
              Read it out in your own words.
            </Text>
          )}
          {live && props.line?.mode !== 'direct' && (
            <span className="adm-row-8">
              <Button size="sm" variant="brand" disabled={props.busy} onClick={props.onSayNext}>
                Copy to chat
              </Button>
              <Button size="sm" disabled={props.busy} onClick={props.onShorter}>
                Shorter
              </Button>
            </span>
          )}
        </Attn>
      )}

      {assist?.playbook && (
        <Card as="section" aria-label="From the playbook" className="adm-assist-block">
          <span className="adm-between">
            <Mono size="sm" className="muted">
              From the playbook
            </Mono>
            <Text size="xs" tone="muted">
              {assist.playbook.title}
            </Text>
          </span>
          <ol className="adm-plain adm-stack-8">
            {assist.playbook.steps.map((s) => (
              <li key={s.n} className="adm-assist-step t-sm" aria-current={s.n === assist.playbook!.current ? 'step' : undefined}>
                <Mono size="sm" className="muted">
                  {String(s.n).padStart(2, '0')}
                </Mono>
                <span>{s.text}</span>
              </li>
            ))}
          </ol>
        </Card>
      )}

      {assist && assist.proposals.length > 0 && (
        <Card as="section" aria-label="Hand to teams" className="adm-assist-block">
          <span className="adm-between">
            <Mono size="sm" className="muted">
              Hand to teams
            </Mono>
            <Text size="xs" tone="muted">
              auto-filled
            </Text>
          </span>
          <ul className="adm-plain adm-stack-8">
            {assist.proposals.map((p) => (
              <Panel as="li" key={p.id} aria-label={p.title} className="adm-assist-proposal">
                <span className="adm-stack-2" style={{ flex: 1 }}>
                  <Text size="sm" style={{ fontWeight: 500 }}>
                    {p.title}
                  </Text>
                  <Text size="xs" tone="muted">
                    {teamLabel(p.team)} · {p.urgency} · {p.scope.replace('_', '-')}
                  </Text>
                </span>
                {p.opened ? (
                  <Text size="sm" tone="sec">
                    Handed ✓
                  </Text>
                ) : (
                  <Button size="sm" variant="primary" disabled={props.busy || !live} onClick={() => props.onOpenJob(p.id)}>
                    Hand over
                  </Button>
                )}
              </Panel>
            ))}
          </ul>
        </Card>
      )}

      {assist && assist.lookedUp.length > 0 && (
        <Card as="section" aria-label="Looked up" className="adm-assist-block">
          <Mono size="sm" className="muted">
            Looked up
          </Mono>
          <dl className="adm-assist-facts">
            {assist.lookedUp.map((f, i) => (
              <div key={`${f.label}-${i}`}>
                <dt className="t-xs muted">{f.label}</dt>
                <dd className="t-sm">{f.value}</dd>
              </div>
            ))}
          </dl>
        </Card>
      )}
    </aside>
  )
}
