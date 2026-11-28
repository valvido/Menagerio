import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import type { LiveRows, Row } from '../../live'
import { Bubble, Button, ButtonLink, Icon, Input, Orb, PhoneLayout, SysLine, Text, TypingBubble, type NavEntry } from '../../ui'
import { voice } from '../../voice'
import { agentThinking, AGENT_NAME, chatItems, newPending, type EventRow, type Pending } from './chat'
import type { Outbox } from './outbox'
import { timeLabel } from './stay'

type Props = {
  tabs: NavEntry[]
  messages: LiveRows<Row<'messages'>>
  /** Messages on their way; held by StayScreen so they outlive this tab. */
  outbox: Outbox
  pending: readonly Pending[]
  events: EventRow[]
  guestName: string | null
}

/** What the quick requests on Your stay start the chat with. */
/** After this long the header says the agent is still on it, so a slow answer does not look like a dead chat. */
const SLOW_MS = 15_000

/** True once `on` has stayed true for `ms`; false again as soon as it turns false. */
function useLongerThan(on: boolean, ms: number): boolean {
  const [long, setLong] = useState(false)
  useEffect(() => {
    if (!on) return
    const timer = setTimeout(() => setLong(true), ms)
    return () => {
      clearTimeout(timer)
      setLong(false)
    }
  }, [on, ms])
  return on && long
}

const ASK: Record<string, string> = {
  extend: 'I’d like to extend my stay. Is that possible?',
  'late-checkout': 'Could I check out later on my last day?',
  person: 'I’d like to talk to a person, please.',
}

/** Chat with the agent (or the colleague who took over), live. */
export function ChatScreen({ tabs, messages, events, outbox, pending }: Props) {
  const [params] = useSearchParams()
  const [draft, setDraft] = useState(() => ASK[params.get('ask') ?? ''] ?? '')
  const endRef = useRef<HTMLDivElement>(null)

  const items = chatItems(messages.rows, events, pending)
  const thinking = agentThinking(messages.rows, pending)
  const slow = useLongerThan(thinking, SLOW_MS)

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' })
  }, [items.length, thinking])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const text = draft.trim()
    if (!text) return
    outbox.add(newPending(messages.rows, pending, crypto.randomUUID(), text))
    setDraft('')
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
              {slow ? 'Still working on it…' : thinking ? 'Thinking…' : 'Replies in seconds · any language'}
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
          {draft.trim() ? (
            <Button type="submit" variant="primary" icon={<Icon name="forward" />} label="Send" style={{ borderRadius: '50%', width: 44, height: 44 }} />
          ) : (
            <ButtonLink to="/stay/voice" variant="primary" icon={<Icon name="mic" />} label="Talk instead" onClick={() => voice.prepare()} style={{ borderRadius: '50%', width: 44, height: 44 }} />
          )}
        </form>
      }
    >
      <div role="log" aria-label="Conversation" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12, flex: 1 }}>
        {items.length === 0 && messages.loading && (
          <Text tone="muted" style={{ alignSelf: 'center' }}>
            Loading your messages…
          </Text>
        )}
        {items.length === 0 && !messages.loading && messages.error && (
          <span role="alert" style={{ alignSelf: 'center', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Text tone="sec">Couldn’t load your messages.</Text>
            <Button size="sm" variant="ghost" onClick={messages.reload}>
              Try again
            </Button>
          </span>
        )}
        {items.length === 0 && !messages.loading && !messages.error && (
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
                  <Button size="sm" variant="ghost" onClick={() => outbox.retry(item.id)}>
                    Try again
                  </Button>
                </span>
              )}
            </div>
          ),
        )}
        {thinking && <TypingBubble />}
        <span className="ui-vh" role="status">
          {slow ? `${AGENT_NAME} is still working on it` : thinking ? `${AGENT_NAME} is writing` : ''}
        </span>
        <div ref={endRef} />
      </div>
    </PhoneLayout>
  )
}
