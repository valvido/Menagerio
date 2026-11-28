import { useEffect, useReducer, useRef, useState, type FormEvent } from 'react'
import type { LiveRows, Row } from '../../live'
import { Bubble, Button, ButtonLink, Display, Icon, Input, Orb, PhoneLayout, SysLine, Text } from '../../ui'
import type { Voice } from '../../voice'
import { agentThinking, AGENT_NAME, chatItems, newPending, type EventRow, type Pending } from './chat'
import type { Outbox } from './outbox'
import { callReducer, canTalkAgain, initialCall, orbFor, wantsMic, type CallState, type FallbackReason, type OrbLook } from './voice-call'

type Props = {
  messages: LiveRows<Row<'messages'>>
  events: EventRow[]
  /** The same outbox as the chat: a spoken turn is a message like any other, sent with channel voice. */
  outbox: Outbox
  pending: readonly Pending[]
  voice: Voice
}

/** At most `lines` lines, then an ellipsis. */
const clamp = (lines: number) => ({ display: '-webkit-box', WebkitLineClamp: lines, WebkitBoxOrient: 'vertical' as const, overflow: 'hidden' })

const PERSON = 'I’d like to talk to a person, please.'

const ORB_LABEL: Record<OrbLook, string> = {
  idle: `${AGENT_NAME}`,
  listen: `${AGENT_NAME} is listening`,
  think: `${AGENT_NAME} is thinking`,
  speak: `${AGENT_NAME} is speaking`,
}

const FALLBACK_NOTE: Record<FallbackReason, string> = {
  no_mic: 'The microphone is off, so type here. I’ll still answer out loud.',
  off: 'Voice isn’t available right now. Type here and I’ll answer.',
  unavailable: 'The voice connection dropped. Type here and I’ll answer.',
  signed_out: 'Voice isn’t available right now. Type here and I’ll answer.',
  chosen: '',
}

/** Talking to the agent out loud: the orb follows the turn, the conversation stays on screen, and typing is always the way out. */
export function VoiceScreen({ messages, events, outbox, pending, voice }: Props) {
  const [call, dispatch] = useReducer(callReducer, initialCall)
  const [draft, setDraft] = useState('')
  const endRef = useRef<HTMLDivElement>(null)

  const items = chatItems(messages.rows, events, pending)
  const thinking = agentThinking(messages.rows, pending)
  const orb = orbFor(call, thinking)

  // The latest copies for the mic's handlers, which outlive a render.
  const latest = useRef({ rows: messages.rows, pending })
  useEffect(() => {
    latest.current = { rows: messages.rows, pending }
  })

  const sendTurn = (text: string, channel: 'chat' | 'voice') => {
    const said = text.trim()
    if (!said) return
    dispatch({ type: 'turn' })
    outbox.add(newPending(latest.current.rows, latest.current.pending, crypto.randomUUID(), said, channel))
  }
  const sendTurnRef = useRef(sendTurn)
  useEffect(() => {
    sendTurnRef.current = sendTurn
  })

  // The mic is open while the call wants it, and closed on mute, on typing and on leaving.
  const micOpen = wantsMic(call)
  useEffect(() => {
    if (!micOpen) return
    let stop: (() => void) | null = null
    let cancelled = false
    voice
      .listen({
        onPartial: (text) => dispatch({ type: 'partial', text }),
        onTurn: (text) => sendTurnRef.current(text, 'voice'),
        onSpeech: () => dispatch({ type: 'guestTalked' }),
        onLost: (reason) => dispatch({ type: 'fellBack', reason }),
      })
      .then(
        (listening) => {
          if (cancelled) return listening.stop()
          stop = listening.stop
          dispatch({ type: 'listening' })
        },
        (e: unknown) => {
          if (cancelled) return
          const reason = (e as { reason?: string })?.reason
          dispatch({ type: 'fellBack', reason: reason === 'no_mic' || reason === 'off' || reason === 'signed_out' ? reason : 'unavailable' })
        },
      )
    return () => {
      cancelled = true
      stop?.()
    }
  }, [micOpen, voice])

  // New replies are spoken one after another; the guest talking stops them.
  useEffect(() => {
    dispatch({ type: 'messages', rows: messages.rows, loading: messages.loading })
  }, [messages.rows, messages.loading])

  const speaking = call.speaking
  useEffect(() => {
    if (!speaking) return
    const speech = voice.speak(speaking.text)
    let current = true
    speech.done.then(
      () => current && dispatch({ type: 'spoken' }),
      () => current && dispatch({ type: 'speechFailed' }),
    )
    return () => {
      current = false
      speech.stop()
    }
  }, [speaking, voice])

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' })
  }, [items.length])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    sendTurn(draft, 'chat')
    setDraft('')
  }

  const typed = call.mode === 'typed'
  const lastReply = [...items].reverse().find((i) => i.kind === 'message' && i.from !== 'guest')
  const lastGuest = [...items].reverse().find((i) => i.kind === 'pending' || (i.kind === 'message' && i.from === 'guest'))
  const big = call.speaking?.text ?? (lastReply && 'text' in lastReply ? lastReply.text : `Hi, I’m ${AGENT_NAME}. Tell me what’s wrong, in any language.`)
  const small = call.heard ? `“${call.heard}”` : lastGuest && 'text' in lastGuest ? `“${lastGuest.text}”` : ''

  return (
    <PhoneLayout
      header={
        <div style={{ padding: '14px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <ButtonLink to="/stay" icon={<Icon name="back" />} label="Back to your stay" style={{ borderRadius: '50%' }} />
          <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <span style={{ fontWeight: 500 }}>{AGENT_NAME}</span>
            <Text size="xs" tone="muted">
              {typed ? 'Typing' : call.muted ? 'Voice · muted' : 'Voice'}
            </Text>
          </span>
          <ButtonLink to="/stay/chat" icon={<Icon name="chat" />} label="Show chat" style={{ borderRadius: '50%' }} />
        </div>
      }
      footer={
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '2px 4px' }}>
          {typed ? (
            <>
              {call.fallback && FALLBACK_NOTE[call.fallback] && (
                <Text size="sm" tone="sec" role="note">
                  {FALLBACK_NOTE[call.fallback]}
                </Text>
              )}
              <form onSubmit={submit} style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                <Input
                  label="Message"
                  hideLabel
                  placeholder={`Message ${AGENT_NAME}`}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  maxLength={4000}
                  autoComplete="off"
                  autoFocus
                  style={{ flex: 1 }}
                />
                <Button type="submit" variant="primary" icon={<Icon name="forward" />} label="Send" disabled={!draft.trim()} style={{ borderRadius: '50%', width: 44, height: 44 }} />
              </form>
              {canTalkAgain(call) && (
                <Button variant="ghost" size="sm" icon={<Icon name="mic" />} onClick={() => dispatch({ type: 'talkInstead' })}>
                  Talk instead
                </Button>
              )}
            </>
          ) : (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 8px' }}>
              <Button
                icon={<Icon name="mic" />}
                label="Mute"
                aria-pressed={call.muted}
                onClick={() => dispatch({ type: 'muted', muted: !call.muted })}
                style={{ width: 56, height: 56, borderRadius: '50%' }}
              />
              <ButtonLink to="/stay" variant="danger" icon={<Icon name="call" />} label="End call" style={{ width: 64, height: 64, borderRadius: '50%' }} />
              <span style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <Button size="sm" onClick={() => sendTurn(PERSON, 'voice')}>
                  A person
                </Button>
                <Button size="sm" variant="ghost" onClick={() => dispatch({ type: 'typeInstead' })}>
                  Type instead
                </Button>
              </span>
            </div>
          )}
        </div>
      }
    >
      {/* The orb and the latest words stay in view; the conversation scrolls beneath them. */}
      <div style={{ padding: '8px 16px 0', display: 'flex', flexDirection: 'column', gap: 12, flex: 1, minHeight: 0 }}>
        <div style={{ display: 'grid', placeItems: 'center', padding: '8px 0', flex: 'none' }}>
          <Orb state={orb} size={150} label={ORB_LABEL[orb]} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, textAlign: 'center', padding: '0 8px', flex: 'none' }}>
          {small && (
            <Text size="sm" tone="muted" as="p" style={{ margin: 0, ...clamp(2) }}>
              {small}
            </Text>
          )}
          <Display size={20} as="p" style={{ lineHeight: 1.3, margin: 0, ...clamp(4) }}>
            {big}
          </Display>
        </div>
        <span className="ui-vh" role="status">
          {orb === 'idle' ? '' : ORB_LABEL[orb]}
        </span>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', borderTop: '1px solid var(--divider)', paddingTop: 12 }}>
          <CallLog items={items} call={call} onRetry={outbox.retry} />
          <div ref={endRef} />
        </div>
      </div>
    </PhoneLayout>
  )
}

/** The whole conversation, the same as the chat, so a guest can read back what was said. */
function CallLog({ items, call, onRetry }: { items: ReturnType<typeof chatItems>; call: CallState; onRetry: (id: string) => void }) {
  return (
    <div role="log" aria-label="Conversation" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {items.map((item) =>
        item.kind === 'line' ? (
          <SysLine key={item.id}>{item.text}</SysLine>
        ) : item.kind === 'message' ? (
          <Bubble key={item.id} from={item.from} role="article" aria-label={item.author} style={{ maxWidth: 290 }}>
            {item.text}
          </Bubble>
        ) : (
          <span key={item.id} style={{ alignSelf: 'flex-start', display: 'flex', flexDirection: 'column', gap: 4, maxWidth: 290 }}>
            <Bubble from="guest" role="article" aria-label="You, sending" style={{ opacity: item.state === 'failed' ? 0.6 : 0.85 }}>
              {item.text}
            </Bubble>
            {item.state === 'failed' && (
              <span role="alert" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Text size="xs" tone="sec">
                  Not sent.
                </Text>
                <Button size="sm" variant="ghost" onClick={() => onRetry(item.id)}>
                  Try again
                </Button>
              </span>
            )}
          </span>
        ),
      )}
      {call.heard && (
        <Bubble from="guest" aria-label="You, speaking" style={{ maxWidth: 290, opacity: 0.6 }}>
          {call.heard}
        </Bubble>
      )}
    </div>
  )
}
