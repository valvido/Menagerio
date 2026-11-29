import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import { afterSignIn, signInGuest, signInStaff, signOut, useSession, type CodeSent, type GuestSignInError, type StaffSignInError } from '../../session'
import { Button, Display, Glass, Icon, Input, Orb, SegmentedToggle, TagBrand, Text, ThemeToggle, useTheme } from '../../ui'
import { voice } from '../../voice'
import loginPhoto from './login-photo.webp'
import './login.css'
import { DemoSignIn } from './DemoSignIn.tsx'
import { StaffCodeForm } from './StaffCodeForm.tsx'

type Mode = 'guest' | 'team'
type View = Mode | 'demo'

const GUEST_ERRORS: Record<GuestSignInError, string> = {
  not_found: 'We couldn’t find a current booking with this code and last name. Check both against your confirmation email.',
  too_many_attempts: 'Too many tries. Please wait a few minutes, then try again.',
  failed: 'Something went wrong on our side. Please try again.',
}

const STAFF_ERRORS: Record<StaffSignInError, string> = {
  invalid_credentials: 'This email and password don’t match.',
  no_access: 'This account has no access to Erio. Ask your team lead.',
  no_phone: 'We need your mobile number to text you a sign-in code. Ask your team lead to add it.',
  too_many_sends: 'We sent several codes already. Please wait a few minutes, then try again.',
  failed: 'Something went wrong on our side. Please try again.',
}

const COPY: Record<View, { eyebrow: string; heading: string; sub: string }> = {
  guest: {
    eyebrow: 'Make yourself at home',
    heading: 'Welcome home',
    sub: 'Everything about your stay in one place, and a host who answers in seconds.',
  },
  team: {
    eyebrow: 'Arbio team',
    heading: 'Welcome back',
    sub: 'Cases, guests and jobs. Everything waiting on you, in one place.',
  },
  demo: {
    eyebrow: 'Demo',
    heading: 'Look around',
    sub: 'Step in as an operator, a guest or Property Management, with the demo data already there.',
  },
}

/** Sign in: guests with booking code and last name, colleagues with their Arbio email. Design: design/screens/Login.dc.html */
export function LoginScreen() {
  const { loading, session } = useSession()
  const location = useLocation()
  const [mode, setMode] = useState<Mode>('guest')
  const [demo, setDemo] = useState(false)
  const { theme } = useTheme()

  if (loading) return null
  if (session?.role) {
    const from = (location.state as { from?: string } | null)?.from
    return <Navigate to={afterSignIn(session.role, from)} replace />
  }

  const view: View = demo ? 'demo' : mode
  const copy = COPY[view]
  return (
    <div className="login">
      {/* The photo, blurred and tinted behind the whole page, so the frame around the photo matches the form side (design: .backdrop + .backdrop-tint). */}
      <div aria-hidden="true" style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
        <div
          style={{
            position: 'absolute',
            inset: '-10%',
            backgroundImage: `url(${loginPhoto})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            filter: 'blur(70px) saturate(130%)',
            opacity: 0.9,
          }}
        />
      </div>
      <div
        aria-hidden="true"
        style={{ position: 'absolute', inset: 0, background: 'var(--background)', opacity: theme === 'dark' ? 0.72 : 0.9 }}
      />
      <main className="login-main">
        <div style={{ position: 'relative', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="disp" style={{ fontSize: 32, letterSpacing: '-0.04em' }}>
            Arbio
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {!demo && (
              <Button variant="secondary" size="sm" onClick={() => setDemo(true)}>
                Demo
              </Button>
            )}
            <ThemeToggle />
          </div>
        </div>

        <div className="login-hero" style={{ position: 'relative', margin: 'auto 0', display: 'flex', flexDirection: 'column', width: '100%', maxWidth: 480 }}>
          <div className="login-intro" style={{ display: 'flex', flexDirection: 'column' }}>
            <TagBrand style={{ alignSelf: 'flex-start' }}>{copy.eyebrow}</TagBrand>
            <Display size={64} as="h1" className="login-heading">
              {copy.heading}
              <span style={{ color: 'var(--color-brand)' }}>.</span>
            </Display>
            <p className="login-sub">{copy.sub}</p>
          </div>

          <Glass className="login-card" style={{ display: 'flex', flexDirection: 'column' }}>
            {demo ? (
              <DemoSignIn onBack={() => setDemo(false)} />
            ) : (
              <>
                <SegmentedToggle<Mode>
                  label="Who are you"
                  value={mode}
                  onChange={setMode}
                  options={[
                    { value: 'guest', label: 'I’m staying with Arbio' },
                    { value: 'team', label: 'Arbio team' },
                  ]}
                />
                {mode === 'guest' ? <GuestForm /> : <TeamForm />}
              </>
            )}
          </Glass>

          {!demo && mode === 'guest' && (
            // The same pill as the agent in the guest app: Arbio, one line, and the round chat button.
            <Link to="/help" className="login-help" aria-label="Can’t get in? Talk to us now, no booking code needed, 24/7" onClick={() => voice.prepare()}>
              <Orb state="listen" size={40} theme="dark" />
              <span className="login-help-text">
                Can’t get in? <span className="login-help-more">Talk to us now</span>
              </span>
              <span className="login-help-chat" aria-hidden="true">
                <Icon name="chat" />
              </span>
            </Link>
          )}
        </div>

        <Text size="xs" tone="sec" style={{ position: 'relative' }}>
          © 2026 Arbio
        </Text>
      </main>

      <aside role="img" aria-label="Whitewashed apartment terrace under a blue sky" className="login-photo" style={{ backgroundImage: `url(${loginPhoto})` }}>
        <Display size={48} as="p" className="login-photo-caption">
          Arrive and feel right at home.
        </Display>
      </aside>
    </div>
  )
}

function GuestForm() {
  const [bookingCode, setBookingCode] = useState('')
  const [lastName, setLastName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<GuestSignInError | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const result = await signInGuest(bookingCode, lastName)
    // On success the session changes and the screen moves on by itself.
    if (!result.ok) {
      setError(result.error)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="login-form" style={{ display: 'flex', flexDirection: 'column' }}>
      <Input
        label="Booking code"
        code
        required
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        placeholder="e.g. BER-88213"
        hint="It’s in your confirmation email."
        value={bookingCode}
        onChange={(e) => setBookingCode(e.target.value)}
      />
      <Input
        label="Last name on the booking"
        required
        autoComplete="family-name"
        placeholder="Zimmerman"
        value={lastName}
        onChange={(e) => setLastName(e.target.value)}
      />
      {error && (
        <Text as="p" role="alert" style={{ margin: 0, color: 'var(--color-danger, #c0392b)' }}>
          {GUEST_ERRORS[error]}
        </Text>
      )}
      <Button type="submit" variant="primary" size="lg" block disabled={busy}>
        {busy ? 'Opening your stay…' : 'Open my stay →'}
      </Button>
    </form>
  )
}

function TeamForm() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<StaffSignInError | null>(null)
  // Set when the password was right and an SMS code is on its way (STAFF_2FA on the server).
  const [codeSent, setCodeSent] = useState<CodeSent | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const result = await signInStaff(email, password)
    if (result.ok) return
    if (result.error === 'code_sent') setCodeSent(result.sent)
    else setError(result.error)
    setBusy(false)
  }

  if (codeSent) {
    return (
      <StaffCodeForm
        sent={codeSent}
        onCancel={() => {
          setCodeSent(null)
          setPassword('')
          void signOut()
        }}
      />
    )
  }

  return (
    <form onSubmit={submit} className="login-form" style={{ display: 'flex', flexDirection: 'column' }}>
      <Input
        label="Work email"
        type="email"
        required
        autoComplete="username"
        placeholder="you@arbio.com"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <Input
        label="Password"
        type="password"
        required
        autoComplete="current-password"
        hint="We open your space: Guest Communication, Guest Experience or Property Management."
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      {error && (
        <Text as="p" role="alert" style={{ margin: 0, color: 'var(--color-danger, #c0392b)' }}>
          {STAFF_ERRORS[error]}
        </Text>
      )}
      <Button type="submit" variant="primary" size="lg" block disabled={busy}>
        {busy ? 'Signing in…' : 'Sign in →'}
      </Button>
    </form>
  )
}
