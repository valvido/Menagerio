import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { send } from '../../api'
import type { LiveRows, Row } from '../../live'
import { Bubble, Button, ButtonLink, Icon, Input, Orb, PhoneLayout, SysLine, Text, type NavEntry } from '../../ui'
import { agentThinking, AGENT_NAME, chatItems, newPending, type EventRow, type Pending } from './chat'
import { timeLabel } from './stay'

type Props = {
  tabs: NavEntry[]
  reservationId: string
  messages: LiveRows<Row<'messages'>>
  events: EventRow[]
  guestName: string | null
}

/** What the quick requests on Your stay start the chat with. */
const ASK: Record<string, string> = {
  extend: 'I’d like to extend my stay. Is that possible?',
  'late-checkout': 'Could I check out later on my last day?',
  person: 'I’d like to talk to a person, please.',
}

/** Chat with the agent (or the colleague who took over), live. */
export function ChatScreen({ tabs, reservationId, messages, events }: Props) {
  const [params] = useSearchParams()
  const [draft, setDraft] = useState(() => ASK[params.get('ask') ?? ''] ?? '')
  const [pending, setPending] = useState<Pending[]>([])
  const endRef = useRef<HTMLDivElement>(null)

  const items = chatItems(messages.rows, events, pending)
  const thinking = agentThinking(pending)

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' })
  }, [items.length, thinking])

  const deliver = (p: Pending) => {
    setPending((all) => all.map((x) => (x.id === p.id ? { ...x, state: 'sending' } : x)))
    send({ type: 'guest.said', reservationId, text: p.text, channel: 'chat' }, { id: p.id }).then(
      () => {
        setPending((all) => all.map((x) => (x.id === p.id ? { ...x, state: 'sent' } : x)))
        // Realtime brings the reply; load once more in case the connection missed it.
        messages.reload()
      },
      () => setPending((all) => all.map((x) => (x.id === p.id ? { ...x, state: 'failed' } : x))),
    )
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const text = draft.trim()
    if (!text) return
    const p = newPending(messages.rows, pending, crypto.randomUUID(), text)
    setPending((all) => [...all, p])
    setDraft('')
    deliver(p)
  }

  return (
    <PhoneLayout
      tabs={tabs}
      header={
        <div style={{ padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 12, borderBottom: '1px solid var(--divider)' }}>
          <ButtonLink to="/stay" icon={<Icon name="back" />} label="Back to your stay" style={{ borderRadius: '50%' }} />
          <Orb state={thinking ? 'think' : 'listen'} size={36} label={thinking ? `${AGENT_NAME} is thinking` : undefined} />
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <span style={{ fontWeight: 500 }}>{AGENT_NAME}</span>
            <Text size="xs" tone="muted">
              {thinking ? 'Thinking…' : 'Replies in seconds · any language'}
            </Text>
          </span>
          <ButtonLink to="/stay/chat?ask=person" size="sm" onClick={() => setDraft(ASK.person)}>
            Talk to a person
          </ButtonLink>
        </div>
      }
      footer={
        <form onSubmit={submit} style={{ display: 'flex', gap: 8, alignItems: 'flex-end', padding: '2px 4px' }}>
          <Input
            label="Message"
            hideLabel
            placeholder={`Message ${AGENT_NAME}`}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={4000}
            autoComplete="off"
            style={{ flex: 1 }}
          />
          <Button type="submit" variant="primary" icon={<Icon name="forward" />} label="Send" disabled={!draft.trim()} style={{ borderRadius: '50%', width: 44, height: 44 }} />
        </form>
      }
    >
      <div role="log" aria-label="Conversation" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12, flex: 1 }}>
        {items.length === 0 && messages.loading && (
          <Text tone="muted" style={{ alignSelf: 'center' }}>
            Loading your messages…
          </Text>
        )}
        {items.length === 0 && !messages.loading && (
          <Bubble from="agent" style={{ maxWidth: 290 }}>
            Hi, I’m {AGENT_NAME}. Tell me what’s wrong or what you need, in any language, and I’ll sort it out.
          </Bubble>
        )}
        {items.map((item) =>
          item.kind === 'line' ? (
            <SysLine key={item.id}>{item.text}</SysLine>
          ) : item.kind === 'message' ? (
            <Bubble key={item.id} from={item.from} role="article" aria-label={`${item.author}, ${timeLabel(item.at)}`} style={{ maxWidth: 290 }}>
              {item.from === 'human' && (
                <Text size="xs" tone="muted" as="div">
                  {item.author}
                </Text>
              )}
              {item.text}
            </Bubble>
          ) : (
            <div key={item.id} style={{ alignSelf: 'flex-start', display: 'flex', flexDirection: 'column', gap: 4, maxWidth: 290 }}>
              <Bubble from="guest" role="article" aria-label="You, sending" style={{ opacity: item.state === 'failed' ? 0.6 : 0.85 }}>
                {item.text}
              </Bubble>
              {item.state === 'failed' && (
                <span role="alert" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Text size="xs" tone="sec">
                    Not sent.
                  </Text>
                  <Button size="sm" variant="ghost" onClick={() => deliver(pending.find((p) => p.id === item.id)!)}>
                    Try again
                  </Button>
                </span>
              )}
            </div>
          ),
        )}
        <span className="ui-vh" role="status">
          {thinking ? `${AGENT_NAME} is writing` : ''}
        </span>
        <div ref={endRef} />
      </div>
    </PhoneLayout>
  )
}
