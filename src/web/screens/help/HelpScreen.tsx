import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router'
import { askForHelp, homeFor, useSession } from '../../session'
import { Bubble, Button, ButtonLink, Icon, Input, Orb, PhoneLayout, Text } from '../../ui'
import { AGENT_NAME } from '../guest/chat'
import { answer, answerFromServer, start, type Ask, type Intake } from './intake'

type Line = { id: number; from: 'agent' | 'guest'; text: string }

const PLACEHOLDER: Partial<Record<Intake['step'], string>> = {
  problem: 'Tell us what’s wrong',
  last_name: 'Last name on the booking',
  booking_code: 'Booking code, e.g. 5173388875',
  contact: 'Phone number or email',
}

/**
 * "Can't get in?" from the sign-in page: the agent helps someone who cannot
 * sign in. It asks for the problem, last name and booking code; when they
 * check out the guest is signed in and lands in their chat, otherwise a
 * colleague reaches them at the phone or email they leave.
 */
export function HelpScreen() {
  const { loading, session } = useSession()
  const navigate = useNavigate()
  const [first] = useState(start)
  const [intake, setIntake] = useState<Intake>(first.intake)
  const [lines, setLines] = useState<Line[]>(() => first.say.map((text, id) => ({ id, from: 'agent', text })))
  const [draft, setDraft] = useState('')
  const nextId = useRef(first.say.length)
  const requestId = useRef(crypto.randomUUID())
  const endRef = useRef<HTMLDivElement>(null)
  // Signed in from here: the guest's chat already has their message and the agent's answer.
  const [signedIn, setSignedIn] = useState(false)

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' })
  }, [lines.length])

  useEffect(() => {
    if (!signedIn) return
    const timer = setTimeout(() => navigate('/stay/chat', { replace: true }), 1200)
    return () => clearTimeout(timer)
  }, [signedIn, navigate])

  const add = (from: Line['from'], texts: string[]) =>
    setLines((all) => [...all, ...texts.map((text) => ({ id: nextId.current++, from, text }))])

  async function sendToServer(state: Intake, ask: Ask) {
    const result = await askForHelp({ requestId: requestId.current, ...ask })
    // The server handles each request id once: only a request that never arrived is sent again with its id.
    if (result.status !== 'failed') requestId.current = crypto.randomUUID()
    const next = answerFromServer(state, result)
    setIntake(next.intake)
    add('agent', next.say)
    if (result.status === 'signed_in') setSignedIn(true)
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const text = draft.trim()
    if (!text || intake.step === 'waiting') return
    setDraft('')
    add('guest', [text])
    const next = answer(intake, text)
    setIntake(next.intake)
    add('agent', next.say)
    if (next.send) void sendToServer(next.intake, next.send)
  }

  if (loading) return null
  // Signed in before asking anything: nothing to help with here. (Signed in from here, they move on to the chat above.)
  if (session?.role && intake.step === 'problem') return <Navigate to={homeFor(session.role)} replace />

  const waiting = intake.step === 'waiting'
  const done = intake.step === 'signed_in' || intake.step === 'handed_to_person'

  return (
    <PhoneLayout
      header={
        <div style={{ padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 12, borderBottom: '1px solid var(--divider)' }}>
          <ButtonLink to="/login" icon={<Icon name="back" />} label="Back to sign in" style={{ borderRadius: '50%' }} />
          <Orb state={waiting ? 'think' : 'listen'} size={36} label={waiting ? `${AGENT_NAME} is looking` : undefined} />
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
      <div role="log" aria-label="Conversation" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12, flex: 1 }}>
        {lines.map((line) => (
          <Bubble key={line.id} from={line.from} role="article" aria-label={line.from === 'agent' ? AGENT_NAME : 'You'} style={{ maxWidth: 290 }}>
            {line.text}
          </Bubble>
        ))}
        <span className="ui-vh" role="status">
          {waiting ? `${AGENT_NAME} is looking up your booking` : ''}
        </span>
        <div ref={endRef} />
      </div>
    </PhoneLayout>
  )
}
