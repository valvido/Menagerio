import { useEffect, useReducer, useRef, useState } from 'react'
import { Link } from 'react-router'
import type { LiveRows, Row } from '../../live'
import { Bubble, Button, ButtonLink, Icon, Mono, Orb, OrbButton, Pill, SysLine, Text } from '../../ui'
import type { Listening, Voice } from '../../voice'
import { agentThinking, AGENT_NAME, chatItems, newPending, type EventRow, type Pending } from './chat'
import type { EscalationEvent } from './escalation'
import type { Outbox } from './outbox'
import { ASK_FOR_PERSON, usePersonOffer } from './usePersonOffer'
import { callReducer, canTalkAgain, initialCall, orbFor, tapFor, wantsMic, type FallbackReason, type OrbLook, type OrbTap } from './voice-call'

type Props = {
  messages: LiveRows<Row<'messages'>>
  events: (EventRow & Pick<EscalationEvent, 'kind'>)[]
  /** The same outbox as the chat: a spoken turn is a message like any other, sent with channel voice. */
  outbox: Outbox
  pending: readonly Pending[]
  voice: Voice
  guestName: string | null
}

const WORD: Record<OrbLook, string> = { idle: 'Ready', listen: 'Listening', think: 'Thinking', speak: 'Speaking' }

/** What pressing the orb does, as its accessible label says it. */
const TAP_LABEL: Record<OrbTap, string> = {
  start: 'Press to start speaking',
  interrupt: 'Press to start speaking',
  stop: 'Press to stop speaking',
  none: 'One moment',
}

const ORB_LABEL: Record<OrbLook, string> = {
  idle: `${AGENT_NAME} is ready`,
  listen: `${AGENT_NAME} is listening`,
  think: `${AGENT_NAME} is thinking`,
  speak: `${AGENT_NAME} is speaking`,
}

const FALLBACK_LINE: Record<FallbackReason, string> = {
  no_mic: 'I can’t hear you: the microphone is off. Type to me instead and I’ll answer.',
  off: 'Talking isn’t available right now. Type to me instead and I’ll answer.',
  unavailable: 'The voice connection dropped. Try again, or type to me instead.',
  signed_out: 'Talking isn’t available right now. Type to me instead and I’ll answer.',
}

const greetingFor = (name: string | null) => `Hi${name ? ` ${name}` : ''}, I’m ${AGENT_NAME}. What can I help you with?`

/** Just after `at`: the conversation of this call starts after the newest message there was when it opened. */
const after = (at: string | undefined) => new Date(at ? Date.parse(at) + 1 : 0).toISOString()

/**
 * Talking to the agent, full screen. Arbio greets first, then waits for the
 * guest to press the Arbio Helios orb to start speaking and press again to
 * stop speaking (a pause shows a hint to press to stop). The mic stays closed
 * while Arbio thinks and speaks, and pressing while it speaks interrupts it.
 * Only Arbio's current line is on screen, with a small pill when it did
 * something; the transcript shows on request. "Talk to a person" appears when
 * it is not going well.
 */
export function VoiceScreen({ messages, events, outbox, pending, voice, guestName }: Props) {
  const [call, dispatch] = useReducer(callReducer, initialCall)
  const [showText, setShowText] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)

  // Where this call's conversation starts: after the newest message when the conversation first loaded.
  const [since, setSince] = useState<string | null>(null)
  if (since === null && !messages.loading) setSince(after(messages.rows.at(-1)?.created_at))

  const thinking = agentThinking(messages.rows, pending)
  const orb = orbFor(call, thinking)
  const person = usePersonOffer(messages.rows, events, since ?? undefined)

  // The latest copies for the mic's handlers, which outlive a render.
  const latest = useRef({ rows: messages.rows, pending })
  useEffect(() => {
    latest.current = { rows: messages.rows, pending }
  })

  const sendTurn = (text: string) => {
    const said = text.trim()
    if (!said) return
    dispatch({ type: 'turn' })
    outbox.add(newPending(latest.current.rows, latest.current.pending, crypto.randomUUID(), said, 'voice'))
  }
  const sendTurnRef = useRef(sendTurn)
  useEffect(() => {
    sendTurnRef.current = sendTurn
  })

  // Arbio says hello first, once.
  const greeting = greetingFor(guestName)
  useEffect(() => {
    dispatch({ type: 'greet', text: greeting })
    // Only as the call opens: a name that loads later does not greet again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The mic is open only while the guest is recording (including while flushing the end of the turn).
  const micOpen = wantsMic(call) && (!thinking || call.ending)
  const listeningRef = useRef<Listening | null>(null)
  useEffect(() => {
    if (!micOpen) return
    let stop: (() => void) | null = null
    let cancelled = false
    voice
      .listen(
        {
          onPartial: (text) => dispatch({ type: 'partial', text }),
          onTurn: (text) => sendTurnRef.current(text),
          onSpeech: () => dispatch({ type: 'guestTalked' }),
          onQuiet: () => dispatch({ type: 'quiet' }),
          onLost: (reason) => dispatch({ type: 'fellBack', reason }),
        },
        { manual: true },
      )
      .then(
        (listening) => {
          if (cancelled) return listening.stop()
          stop = listening.stop
          listeningRef.current = listening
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
      listeningRef.current = null
      stop?.()
    }
  }, [micOpen, voice])

  const tap = tapFor(call, thinking)
  const onOrb = () => {
    // A press is a gesture: the browser lets Arbio be heard from here on.
    voice.prepare()
    if (tap === 'start' || tap === 'interrupt') return dispatch({ type: 'startSpeaking' })
    if (tap !== 'stop') return
    const listening = listeningRef.current
    if (!listening) return dispatch({ type: 'nothingSaid' })
    dispatch({ type: 'ending' })
    void listening.finish().then((text) => {
      if (listeningRef.current !== listening) return
      if (text.trim()) sendTurnRef.current(text)
      else dispatch({ type: 'nothingSaid' })
    })
  }

  // New replies are spoken one after another; pressing the orb stops them and starts listening.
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

  const items = chatItems(messages.rows, events, pending)
  useEffect(() => {
    if (showText) endRef.current?.scrollIntoView?.({ block: 'end' })
  }, [items.length, showText])

  const inCall = (at: string) => since !== null && Date.parse(at) >= Date.parse(since)
  const lastReply = messages.rows.filter((m) => m.visibility === 'guest' && m.author_kind !== 'guest' && inCall(m.created_at)).at(-1)
  const line = call.mode === 'typed' && call.fallback ? FALLBACK_LINE[call.fallback] : (call.speaking?.text ?? lastReply?.body ?? greeting)
  // What Arbio did, as one small pill: the newest guest-visible step since the call opened.
  const did = events.filter((e) => e.visibility === 'guest' && e.guest_line && inCall(e.occurred_at)).at(-1)?.guest_line

  const askForPerson = () => {
    person.markAsked()
    sendTurn(ASK_FOR_PERSON)
  }

  const recording = call.mode === 'starting' || call.mode === 'voice'
  // Clear visible hint right underneath the orb telling the guest what pressing does.
  const actionHint =
    call.mode === 'typed'
      ? null
      : call.ending || thinking
        ? 'One moment…'
        : call.quiet
          ? 'Done? Press to stop speaking'
          : recording
            ? 'Press to stop speaking'
            : 'Press to start speaking'

  return (
    <div className="guest-voice">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 16px 0', flex: 'none' }}>
        <ButtonLink to="/stay" icon={<Icon name="close" />} label="Close" style={{ borderRadius: '50%' }} />
        <Button size="sm" variant={showText ? 'primary' : 'secondary'} aria-pressed={showText} onClick={() => setShowText((v) => !v)} style={{ borderRadius: 999 }}>
          {showText ? 'Hide text' : 'Show text'}
        </Button>
      </div>

      {showText ? (
        <div className="guest-transcript" style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '16px 20px 8px', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
          <div role="log" aria-label="Conversation" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {items.map((item) =>
              item.kind === 'line' ? (
                <SysLine key={item.id}>{item.text}</SysLine>
              ) : item.kind === 'message' && item.from !== 'guest' ? (
                <Text key={item.id} size="sm" as="p" role="article" aria-label={item.author} style={{ margin: 0, maxWidth: 300, lineHeight: 1.45 }}>
                  {item.text}
                </Text>
              ) : (
                <Bubble key={item.id} from="guest" role="article" aria-label="You" style={{ alignSelf: 'flex-end', maxWidth: 280, opacity: item.kind === 'pending' ? 0.85 : 1 }}>
                  {item.text}
                </Bubble>
              ),
            )}
            <div ref={endRef} />
          </div>
        </div>
      ) : (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 18, padding: '0 28px' }}>
          <Mono size="sm" className="muted">
            {AGENT_NAME}
          </Mono>
          <p className={orb === 'speak' || call.mode === 'typed' ? 'disp guest-voice-line' : 'disp guest-voice-line past'} aria-live="polite">
            {line}
          </p>
          {did && call.mode !== 'typed' && (
            <Pill tone="agent" style={{ alignSelf: 'flex-start', height: 32, padding: '0 12px' }}>
              {did}
            </Pill>
          )}
        </div>
      )}

      <div style={{ flex: 'none', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, padding: '0 16px 36px' }}>
        {call.mode === 'typed' ? (
          <Orb state={orb} size={showText ? 96 : 132} level={voice.level} />
        ) : (
          <OrbButton
            state={orb}
            size={showText ? 96 : orb === 'listen' ? 168 : 132}
            level={voice.level}
            pressed={recording}
            disabled={tap === 'none'}
            label={`${WORD[orb]} · ${TAP_LABEL[tap]}`}
            onClick={onOrb}
          />
        )}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, textAlign: 'center' }}>
          <Mono size="sm" className="muted">
            {call.mode === 'typed' ? 'Voice off' : WORD[orb]}
          </Mono>
          {actionHint && (
            <Text size="sm" tone={call.quiet ? 'default' : 'sec'} className={call.quiet ? 'guest-voice-hint' : undefined}>
              {actionHint}
            </Text>
          )}
        </div>
        <span className="ui-vh" role="status">
          {call.mode === 'typed' ? '' : call.quiet ? 'Done? Press to stop speaking' : ORB_LABEL[orb]}
        </span>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
          {call.mode === 'typed' && canTalkAgain(call) && (
            <Button size="sm" variant="ghost" icon={<Icon name="mic" size={16} />} onClick={() => dispatch({ type: 'talkInstead' })} style={{ borderRadius: 999 }}>
              Try again
            </Button>
          )}
          <Link to="/stay/chat" className="guest-voice-chip">
            <Icon name="chat" size={16} />
            Type instead
          </Link>
          {person.offer && (
            <Button size="sm" variant="brand" className="guest-person" onClick={askForPerson}>
              Talk to a person
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
