// The agent's live view of a case (package 17, design/screens/Demo-Agent): a
// tab of the case page. Every step the agent takes, as it happens, with Take
// over at the top and the conversation beside it. Takes props and reaches no
// module, so it can be rendered alone.
import type { ReactNode } from 'react'
import { brainNodeUrl } from '../../../domain/playbook'
import { Bubble, Button, ButtonLink, Card, Display, Icon, Mono, Orb, Pill, SysLine, Text, UrgencyPill } from '../../ui'
import type { Stay } from './data'
import type { AgentStep } from './logic/agentLive'
import { stepTime } from './logic/agentLive'
import type { CaseActions } from './logic/caseActions'
import type { CaseRow } from './logic/cases'
import { clockTime } from './logic/time'
import type { TimelineItem } from './logic/timeline'

export type AgentLiveViewProps = {
  c: CaseRow
  stay: Stay | undefined
  holderName: string | null
  actions: CaseActions
  steps: AgentStep[]
  /** The conversation as the guest sees it. */
  conversation: TimelineItem[]
  /** Call guest: the call starts in Live assist. The button is left out without it. */
  onCallGuest?(): void
  busy: boolean
  error: string | null
  /** Combined top utility bar (queue trigger, breadcrumb, tabs). Takes precedence over `tabs`. */
  topBar?: ReactNode
  /** The tabs of the case page, shown at the top. */
  tabs: ReactNode
  /** Optional right context column rendered beside the live view. */
  side?: ReactNode
  onTakeOver(): void
}

const HOLDER: Record<CaseActions['heldBy'], string> = { agent: 'Agent handling', me: 'You are handling', colleague: 'Colleague handling' }

export function AgentLiveView(props: AgentLiveViewProps) {
  const { c, stay, actions, steps } = props
  const guest = stay?.guestName ?? 'Guest'
  return (
    <div className="adm-case-main">
      <div className="adm-case-chrome">
        {props.topBar ?? props.tabs}
        <header className="adm-case-head">
          <span className="adm-stack-4" style={{ flex: 1, minWidth: 220 }}>
            <span className="adm-row-8 adm-wrap">
              <Pill tone={actions.heldBy === 'agent' ? 'agent' : 'progress'}>
                {actions.heldBy === 'colleague' && props.holderName ? `${props.holderName} handling` : HOLDER[actions.heldBy]}
              </Pill>
              <UrgencyPill urgency={c.urgency} />
              {c.status === 'needs_you' && <Pill tone="needs">Needs you</Pill>}
            </span>
            <Display size={20} as="h1" className="adm-case-title">
              {c.title}
            </Display>
            <Text size="sm" tone="sec" className="adm-case-meta">
              {[stay?.unitName, `case ${c.id}`, `opened ${clockTime(c.created_at)}`, guest].filter(Boolean).join(' · ')}
            </Text>
          </span>
          <span className="adm-case-actions">
            {actions.takeOver && (
              <Button variant="brand" size="sm" className="adm-cta-primary" disabled={props.busy} onClick={props.onTakeOver}>
                {actions.heldBy === 'colleague' ? `Take over from ${props.holderName ?? 'a colleague'}` : 'Take over'}
              </Button>
            )}
            {props.onCallGuest && (
              <Button size="sm" variant="secondary" disabled={props.busy} icon={<Icon name="call" size={14} />} onClick={props.onCallGuest}>
                Call guest
              </Button>
            )}
          </span>
        </header>
      </div>

      {props.error && (
        <Text role="alert" size="sm" className="ui-error adm-conv-error">
          {props.error}
        </Text>
      )}

      <div className={props.side ? 'adm-case-workspace' : 'adm-case-workspace is-single'}>
        <section aria-label="Agent live view" className="adm-conversation">
          <div className="adm-live">
            <Card className="adm-live-steps">
              <div role="log" aria-label="What the agent does">
                {steps.length === 0 ? (
                  <Text tone="sec" style={{ padding: '12px 0' }}>
                    The agent has not acted on this case yet.
                  </Text>
                ) : (
                  <ol className="adm-live-list">
                    {steps.map((step) => (
                      <li key={step.key} className={`adm-live-step is-${step.tone}`}>
                        <StepMark tone={step.tone} />
                        <Mono size="sm" className="muted">
                          {stepTime(step)}
                        </Mono>
                        <span className="adm-stack-2" style={{ minWidth: 0 }}>
                          <Text size="sm" style={{ fontWeight: 600 }}>
                            {step.label}
                          </Text>
                          <Text size="sm" style={{ overflowWrap: 'anywhere' }}>
                            {step.text}
                          </Text>
                          {step.detail && (
                            <Text size="xs" tone="muted">
                              {step.detail}
                            </Text>
                          )}
                          {step.citations && step.citations.length > 0 && (
                            <span className="adm-row-8 adm-wrap" role="group" aria-label="Playbook sources used">
                              {step.citations.map((src) => (
                                <ButtonLink key={src.id} size="sm" variant="ghost" to={brainNodeUrl(src.id)}>
                                  {src.title}
                                  {src.needsChecking ? ' · check' : ''}
                                </ButtonLink>
                              ))}
                            </span>
                          )}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </Card>

            <Card as="section" aria-label="Conversation with the guest" className="adm-live-chat">
              <Mono size="sm" className="muted">
                Conversation
              </Mono>
              {props.conversation.length === 0 && <Text tone="sec">No messages yet.</Text>}
              {props.conversation.map((item) =>
                item.type === 'event' ? (
                  <SysLine key={item.key}>
                    {item.summary} · {clockTime(item.at)}
                  </SysLine>
                ) : (
                  <Bubble
                    key={item.key}
                    from={item.from === 'guest' ? 'guest' : item.from === 'agent' ? 'agent' : 'human'}
                    className="adm-bubble"
                    style={{ alignSelf: item.from === 'guest' ? 'flex-start' : 'flex-end', maxWidth: '90%' }}
                  >
                    {item.body}
                  </Bubble>
                ),
              )}
            </Card>
          </div>
        </section>

        {props.side}
      </div>
    </div>
  )
}

/** The round mark before a step: a check when done, ! when it failed, the orb while the agent waits. */
function StepMark({ tone }: { tone: AgentStep['tone'] }) {
  if (tone === 'now') return <Orb state="think" size={22} />
  return (
    <span aria-hidden="true" className={`adm-live-mark is-${tone}`}>
      {tone === 'bad' ? '!' : tone === 'next' ? '' : <Icon name="check" size={11} />}
    </span>
  )
}
