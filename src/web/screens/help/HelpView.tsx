import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router'
import { homeFor, type Session } from '../../session/claims'
import type { HelpAnswer, HelpRequest } from '../../session'
import { Bubble, Button, ButtonLink, Icon, Input, Mono, Orb, OrbButton, PhoneLayout, Text, type OrbState } from '../../ui'
import type { Listening, Speaking, Voice, VoiceErrorReason } from '../../voice'
import { AGENT_NAME } from '../guest/chat'
import { HeardLine } from '../guest/HeardLine'
import { answer, answerFromServer, start, type Ask, type Intake } from './intake'

type Line = { id: number; from: 'agent' | 'guest'; text: string }

const PLACEHOLDER: Partial<Record<Intake['step'], string>> = {
  problem: 'Tell us what’s wrong',
  last_name: 'Last name on the booking',
  booking_code: 'Booking code, e.g. 5173388875',
  contact: 'Phone number or email',
}

const WORD: Record<OrbState, string> = { idle: 'Ready', listen: 'Listening', think: 'Thinking', speak: 'Speaking' }

const ORB_LABEL: Record<OrbState, string> = {
  idle: `${AGENT_NAME} is ready`,
  listen: `${AGENT_NAME} is listening`,
  think: `${AGENT_NAME} is looking up your booking`,
  speak: `${AGENT_NAME} is speaking`,
}

const VOICE_NOTE: Record<VoiceErrorReason, string> = {
  no_mic: 'Microphone is off. Type below and we’ll help.',
  off: 'Voice isn’t available right now. Type below and we’ll help.',
  unavailable: 'Voice connection dropped. Press the orb to try again, or type below.',
  signed_out: 'Voice isn’t available right now. Type below and we’ll help.',
}

export type HelpViewProps = {
  loading: boolean
  session: Session | null
  voice: Voice
  askForHelp: (request: HelpRequest) => Promise<HelpAnswer>
}

/**
 * Pure screen view for "Can't get in?" so an unregistered guest can either
 * press the Arbio Helios orb to speak (press to start / press to stop, manual
 * half-duplex turns) or type below.
 */
export function HelpView({ loading, session, voice, askForHelp }: HelpViewProps) {
  const navigate = useNavigate()
  const [first] = useState(start)
  const [intake, setIntake] = useState<Intake>(first.intake)
  const [lines, setLines] = useState<Line[]>(() => first.say.map((text, id) => ({ id, from: 'agent', text })))
  const [draft, setDraft] = useState('')
  const [recording, setRecording] = useState(false)
  const [ending, setEnding] = useState(false)
  const [heard, setHeard] = useState('')
  // The mic is open and the guest can be heard. Until then the orb says it is connecting.
  const [live, setLive] = useState(false)
  // The last spoken turn ended with nothing heard: the screen says so, until they press to speak again or type.
  const [missed, setMissed] = useState(false)
  const [quiet, setQuiet] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [voiceError, setVoiceError] = useState<VoiceErrorReason | null>(null)
  const nextId = useRef(first.say.length)
  const requestId = useRef(crypto.randomUUID())
  const endRef = useRef<HTMLDivElement>(null)
  const [signedIn, setSignedIn] = useState(false)

  const mountedRef = useRef(true)
  const usedVoice = useRef(false)
  const canSpeak = useRef(true)
  const finishingRef = useRef(false)
  const listeningRef = useRef<Listening | null>(null)
  const activeSpeech = useRef<Speaking | null>(null)
  const intakeRef = useRef(intake)
  useEffect(() => {
    intakeRef.current = intake
  })

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' })
  }, [lines.length])

  useEffect(() => {
    if (!signedIn) return
    const dest = usedVoice.current ? '/stay/voice' : '/stay/chat'
    const timer = setTimeout(() => navigate(dest, { replace: true }), 1200)
    return () => clearTimeout(timer)
  }, [signedIn, navigate])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      listeningRef.current?.stop()
      listeningRef.current = null
      activeSpeech.current?.stop()
      activeSpeech.current = null
    }
  }, [])

  const add = (from: Line['from'], texts: string[]) =>
    setLines((all) => [...all, ...texts.map((text) => ({ id: nextId.current++, from, text }))])

  const speakLines = (texts: string[]) => {
    if (!mountedRef.current || !usedVoice.current || !canSpeak.current || texts.length === 0) return
    const spoken = texts.join(' ').trim()
    if (!spoken) return
    activeSpeech.current?.stop()
    const speech = voice.speak(spoken)
    activeSpeech.current = speech
    setSpeaking(true)
    void speech.done.then(
      () => {
        if (mountedRef.current && activeSpeech.current === speech) {
          activeSpeech.current = null
          setSpeaking(false)
        }
      },
      () => {
        if (mountedRef.current && activeSpeech.current === speech) {
          activeSpeech.current = null
          canSpeak.current = false
          setSpeaking(false)
        }
      },
    )
  }

  async function sendToServer(state: Intake, ask: Ask) {
    const result = await askForHelp({ requestId: requestId.current, ...ask })
    if (!mountedRef.current) return
    // The server handles each request id once: only a request that never arrived is sent again with its id.
    if (result.status !== 'failed') requestId.current = crypto.randomUUID()
    const next = answerFromServer(state, result)
    intakeRef.current = next.intake
    setIntake(next.intake)
    add('agent', next.say)
    speakLines(next.say)
    if (result.status === 'signed_in') setSignedIn(true)
  }

  const handleGuestText = (text: string) => {
    const said = text.trim()
    const current = intakeRef.current
    if (!said || current.step === 'waiting' || current.step === 'signed_in' || current.step === 'handed_to_person') return
    add('guest', [said])
    const next = answer(current, said)
    intakeRef.current = next.intake
    setIntake(next.intake)
    add('agent', next.say)
    speakLines(next.say)
    if (next.send) void sendToServer(next.intake, next.send)
  }

  const handleGuestTextRef = useRef(handleGuestText)
  useEffect(() => {
    handleGuestTextRef.current = handleGuestText
  })

  // Mic opens only while recording (including while flushing the end of the turn).
  useEffect(() => {
    if (!recording) return
    let stop: (() => void) | null = null
    let cancelled = false
    voice
      .listen(
        {
          onPartial: (text) => {
            if (!text.trim()) return
            setHeard(text)
            setQuiet(false)
          },
          onTurn: (text) => {
            if (!finishingRef.current && text.trim()) {
              setRecording(false)
              setHeard('')
              setQuiet(false)
              handleGuestTextRef.current(text)
            }
          },
          onSpeech: () => setQuiet(false),
          onQuiet: () => setQuiet(true),
          onLost: (reason) => {
            finishingRef.current = false
            setVoiceError(reason)
            setEnding(false)
            setRecording(false)
            setHeard('')
            setQuiet(false)
            if (reason !== 'no_mic') canSpeak.current = false
          },
        },
        // The mic stays open between turns, so each one is heard from its first word.
        { manual: true, warm: true },
      )
      .then(
        (listening) => {
          if (cancelled) return listening.stop()
          stop = listening.stop
          listeningRef.current = listening
          setLive(true)
        },
        (e: unknown) => {
          if (cancelled) return
          const raw = (e as { reason?: string })?.reason
          const reason: VoiceErrorReason = raw === 'no_mic' || raw === 'off' || raw === 'signed_out' ? raw : 'unavailable'
          if (reason !== 'no_mic') canSpeak.current = false
          setVoiceError(reason)
          setEnding(false)
          setRecording(false)
          setHeard('')
          setQuiet(false)
        },
      )
    return () => {
      cancelled = true
      listeningRef.current = null
      setLive(false)
      stop?.()
    }
  }, [recording, voice])
  // The mic kept open between turns closes when the guest leaves.
  useEffect(() => () => voice.rest?.(), [voice])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const text = draft.trim()
    if (!text || intake.step === 'waiting') return
    if (recording && !ending) {
      setRecording(false)
      setHeard('')
      setQuiet(false)
    }
    setDraft('')
    setMissed(false)
    handleGuestText(text)
  }

  const toggleSpeaking = () => {
    if (ending || intake.step === 'waiting') return
    voice.prepare()
    usedVoice.current = true
    if (recording) {
      const listening = listeningRef.current
      if (!listening) {
        setRecording(false)
        setHeard('')
        setQuiet(false)
        setMissed(true)
        return
      }
      finishingRef.current = true
      setEnding(true)
      setQuiet(false)
      void listening.finish().then((text) => {
        if (listeningRef.current !== listening) return
        finishingRef.current = false
        setEnding(false)
        setRecording(false)
        setHeard('')
        setQuiet(false)
        if (text.trim()) handleGuestTextRef.current(text)
        else setMissed(true)
      })
    } else {
      activeSpeech.current?.stop()
      activeSpeech.current = null
      setSpeaking(false)
      setVoiceError(null)
      setHeard('')
      setQuiet(false)
      setMissed(false)
      setRecording(true)
    }
  }

  if (loading) return null
  // Signed in before asking anything: nothing to help with here. (Signed in from here, they move on to the stay app above.)
  if (session?.role && intake.step === 'problem') return <Navigate to={homeFor(session.role)} replace />

  const waiting = intake.step === 'waiting'
  const done = intake.step === 'signed_in' || intake.step === 'handed_to_person'
  const voiceBlocked = voiceError === 'no_mic' || voiceError === 'off' || voiceError === 'signed_out'
  const showQuiet = recording && !ending && quiet && Boolean(heard)
  const connecting = recording && !live && !ending
  const orbState: OrbState = ending || waiting || connecting ? 'think' : recording ? 'listen' : speaking ? 'speak' : 'idle'
  const actionLabel = recording ? 'Press to stop speaking' : 'Press to start speaking'
  const visibleHint = ending ? 'One moment…' : waiting ? 'Looking up your booking…' : connecting ? 'Connecting…' : missed && !recording ? 'I didn’t catch that. Press and try again.' : showQuiet ? 'Done? Press to stop speaking' : actionLabel

  return (
    <PhoneLayout
      header={
        <div style={{ padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 12, borderBottom: '1px solid var(--divider)' }}>
          <ButtonLink to="/login" icon={<Icon name="back" />} label="Back to sign in" style={{ borderRadius: '50%' }} />
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <span style={{ fontWeight: 500 }}>Can’t get in?</span>
            <Text size="xs" tone="muted">
              No sign-in needed · 24/7 · any language
            </Text>
          </span>
        </div>
      }
      footer={
        done ? (
          intake.step === 'handed_to_person' && (
            <div style={{ display: 'flex', justifyContent: 'center', padding: 8 }}>
              <ButtonLink to="/login">Back to sign in</ButtonLink>
            </div>
          )
        ) : (
          <form onSubmit={submit} style={{ display: 'flex', gap: 8, alignItems: 'flex-end', padding: '2px 4px' }}>
            <Input
              label="Message"
              hideLabel
              placeholder={PLACEHOLDER[intake.step] ?? 'Message'}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={2000}
              autoComplete="off"
              disabled={waiting}
              style={{ flex: 1 }}
            />
            <Button
              type="submit"
              variant="primary"
              icon={<Icon name="forward" />}
              label="Send"
              disabled={waiting || !draft.trim()}
              style={{ borderRadius: '50%', width: 44, height: 44 }}
            />
          </form>
        )
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
        {/* Press-to-speak Arbio Helios orb stage for unregistered guests */}
        <div
          style={{
            flex: 'none',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 10,
            padding: '22px 16px 14px',
            borderBottom: '1px solid var(--divider)',
          }}
        >
          {done || voiceBlocked ? (
            <Orb state={orbState} size={108} level={voice.level} />
          ) : (
            <OrbButton
              state={orbState}
              size={recording ? 128 : 108}
              level={voice.level}
              pressed={recording}
              disabled={waiting || ending}
              label={actionLabel}
              onClick={toggleSpeaking}
            />
          )}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, textAlign: 'center' }}>
            <Mono size="sm" className="muted">
              {voiceBlocked ? 'Voice off' : connecting ? 'Connecting' : WORD[orbState]}
            </Mono>
            {voiceError ? (
              <Text size="xs" tone="sec">
                {VOICE_NOTE[voiceError]}
              </Text>
            ) : (
              !done && (
                <Text size="sm" tone={showQuiet ? 'default' : 'sec'}>
                  {visibleHint}
                </Text>
              )
            )}
          </div>
          {!voiceError && <HeardLine heard={heard} reserve={recording} />}
          <span className="ui-vh" role="status">
            {voiceBlocked ? '' : showQuiet ? 'Done? Press to stop speaking' : waiting ? ORB_LABEL.think : ORB_LABEL[orbState]}
          </span>
        </div>

        <div role="log" aria-label="Conversation" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12, flex: 1, overflowY: 'auto' }}>
          {lines.map((line) => (
            <Bubble key={line.id} from={line.from} role="article" aria-label={line.from === 'agent' ? AGENT_NAME : 'You'} style={{ maxWidth: 290 }}>
              {line.text}
            </Bubble>
          ))}
          <div ref={endRef} />
        </div>
      </div>
    </PhoneLayout>
  )
}
