import { useEffect, useReducer, useRef, useState } from 'react'
import { Link } from 'react-router'
import type { LiveRows, Row } from '../../live'
import { Button, ButtonLink, Icon, Mono, Orb, OrbButton, Pill, Text } from '../../ui'
import { canCallDirect, useLine } from '../../line'
import type { Listening, Voice } from '../../voice'
import { agentStage, AGENT_NAME, newPending, type EventRow, type Pending } from './chat'
import type { EscalationEvent } from './escalation'
import { HeardLine } from './HeardLine'
import type { Outbox } from './outbox'
import { useCallLine } from './useCallLine'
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

const WORD: Record<OrbLook, string> = { idle: 'Ready', connect: 'Connecting', listen: 'Listening', wait: 'Waiting', think: 'Thinking', speak: 'Speaking' }

/** The line at the top while the guest's turn is on its way, and while Arbio works on it. */
const WAITING_LINE = `Waiting for ${AGENT_NAME}…`
const MISSED_LINE = 'I didn’t catch that. Press and try again.'
/** Above a reply that is shown because it could not be spoken. */
const UNHEARD_NOTE = `${AGENT_NAME} can’t be heard right now. Here is the answer:`

/** What pressing the orb does, as its accessible label says it. */
const TAP_LABEL: Record<OrbTap, string> = {
  start: 'Press to start speaking',
  interrupt: 'Press to start speaking',
  stop: 'Press to stop speaking',
  none: 'One moment',
}

const ORB_LABEL: Record<OrbLook, string> = {
  idle: `${AGENT_NAME} is ready`,
  connect: `Connecting to ${AGENT_NAME}`,
  listen: `${AGENT_NAME} is listening`,
  wait: `Waiting for ${AGENT_NAME}`,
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
 * stop speaking (a pause shows a hint to press to stop). From that press the
 * screen says it is waiting for Arbio, then that Arbio is thinking once the turn
 * reached it; a turn with nothing heard says so. The mic stays closed
 * while Arbio thinks and speaks, and pressing while it speaks interrupts it.
 * Arbio's words are spoken, not shown (they are in the messages); a small pill
 * says when it did something. "Talk to a person" appears when
 * it is not going well.
 */
export function VoiceScreen({ messages, events, outbox, pending, voice, guestName }: Props) {
  const [call, dispatch] = useReducer(callReducer, initialCall)

  // A colleague who speaks the guest's language took the call: their own voice, browser to browser (direct).
  // The screen stays as it is: the orb moves with the colleague's voice, and pressing it mutes and unmutes the guest.
  const { line: callLine, switched } = useCallLine()
  const direct = callLine?.mode === 'direct' && canCallDirect()
  const colleague = useLine(direct ? callLine.room : null, 'guest', { onMode: switched })
  // Muted on this call only: the next call starts with the guest heard.
  const [mutedOn, setMutedOn] = useState<string | null>(null)
  const muted = direct && mutedOn === callLine.callId
  useEffect(() => {
    dispatch({ type: 'direct', on: direct })
  }, [direct])
  const setLineMuted = colleague.setMuted
  useEffect(() => {
    setLineMuted(muted)
  }, [muted, setLineMuted])

  // Where this call's conversation starts: after the newest message when the conversation first loaded.
  const [since, setSince] = useState<string | null>(null)
  if (since === null && !messages.loading) setSince(after(messages.rows.at(-1)?.created_at))

  // On a direct call nobody waits for Arbio: the colleague answers in their own voice.
  // Waiting until the guest's turn is in the conversation (the agent has it), thinking from then on.
  const stage = direct ? 'none' : agentStage(messages.rows, pending)
  const thinking = stage !== 'none'
  const orb: OrbLook = direct ? (muted ? 'idle' : 'listen') : orbFor(call, thinking, stage === 'thinking')
  const busy = orb === 'wait' || orb === 'think'
  // The orb itself has no look of its own for waiting: it moves as when thinking.
  const orbState = orb === 'wait' || orb === 'connect' ? 'think' : orb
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
  // On a direct call it listens all along unless muted, turn by turn, so the colleague's copilot follows what is said.
  const micOpen = direct ? !muted && call.mode !== 'typed' : wantsMic(call) && (!thinking || call.ending)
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
        // The mic stays open between the guest's turns, so each one is heard from its first word.
        { manual: !direct, warm: true },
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
  }, [micOpen, voice, direct])

  // The mic kept open between turns closes when the guest leaves the call or turns to typing.
  const typed = call.mode === 'typed'
  useEffect(() => {
    if (typed) voice.rest?.()
  }, [typed, voice])
  useEffect(() => () => voice.rest?.(), [voice])

  const tap: OrbTap = direct ? (muted ? 'start' : 'stop') : tapFor(call, thinking)
  const onOrb = () => {
    // A press is a gesture: the browser lets Arbio be heard from here on.
    voice.prepare()
    if (direct) return setMutedOn(muted ? null : callLine.callId)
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
    // Until the first sound plays, Arbio still looks like it is thinking.
    void speech.heard.then(() => current && dispatch({ type: 'audible' }))
    speech.done.then(
      () => current && dispatch({ type: 'spoken' }),
      () => current && dispatch({ type: 'speechFailed' }),
    )
    return () => {
      current = false
      speech.stop()
    }
  }, [speaking, voice])

  const inCall = (at: string) => since !== null && Date.parse(at) >= Date.parse(since)
  const fallback = call.mode === 'typed' && call.fallback ? FALLBACK_LINE[call.fallback] : null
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
      : busy
        ? 'One moment…'
        : orb === 'connect'
          ? 'Connecting…'
        : direct
          ? muted
            ? 'Press to start speaking'
            : 'Press to stop speaking'
          : call.quiet
          ? 'Done? Press to stop speaking'
          : recording
            ? 'Press to stop speaking'
            : 'Press to start speaking'

  return (
    <div className="guest-voice">
      <div style={{ display: 'flex', alignItems: 'center', padding: '16px 16px 0', flex: 'none' }}>
        <ButtonLink to="/stay" icon={<Icon name="close" />} label="Close" style={{ borderRadius: '50%' }} />
      </div>

      {/* At the top: the greeting, "Thinking…" while Arbio works on an answer, or why voice is off.
          Arbio's replies are heard, not read: they are in the messages. */}
      <div style={{ flex: 'none', display: 'flex', flexDirection: 'column', gap: 18, padding: '28px 28px 0' }}>
        <Mono size="sm" className="muted">
          {AGENT_NAME}
        </Mono>
        {fallback ? (
          <p className="disp guest-voice-line" aria-live="polite">
            {fallback}
          </p>
        ) : busy ? (
          <p className="disp guest-voice-line guest-voice-thinking" aria-hidden="true">
            {orb === 'wait' ? WAITING_LINE : 'Thinking…'}
          </p>
        ) : call.unheard && call.mode !== 'typed' ? (
          // The reply could not be spoken: the guest reads it instead, smaller than the greeting so a long one fits.
          <div aria-live="polite" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <Text size="sm" tone="sec">
              {UNHEARD_NOTE}
            </Text>
            <p className="guest-voice-line" style={{ fontSize: 20, lineHeight: 1.35 }}>
              {call.unheard}
            </p>
          </div>
        ) : call.missed && orb === 'idle' ? (
          <p className="disp guest-voice-line" aria-live="polite">
            {MISSED_LINE}
          </p>
        ) : (
          <p className="disp guest-voice-line">{greeting}</p>
        )}
        {did && call.mode !== 'typed' && (
          <Pill tone="agent" style={{ alignSelf: 'flex-start', height: 32, padding: '0 12px' }}>
            {did}
          </Pill>
        )}
      </div>

      {/* The orb in the middle of the space under the top line. */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, padding: '24px 16px' }}>
        {call.mode === 'typed' ? (
          <Orb state={orbState} size={132} level={direct ? colleague.level : voice.level} />
        ) : (
          <OrbButton
            state={orbState}
            size={orb === 'listen' ? 168 : 132}
            level={direct ? colleague.level : voice.level}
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
        {/* Small, under the hint: the guest sees their words arrive. Not on a direct call, where a person listens. */}
        {!direct && call.mode !== 'typed' && <HeardLine heard={call.heard} reserve={recording} />}
        <span className="ui-vh" role="status">
          {call.mode === 'typed' ? '' : call.quiet ? 'Done? Press to stop speaking' : ORB_LABEL[orb]}
        </span>
      </div>

      {/* The ways out at the bottom. */}
      <div style={{ flex: 'none', display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap', padding: '0 16px 36px' }}>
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
  )
}
