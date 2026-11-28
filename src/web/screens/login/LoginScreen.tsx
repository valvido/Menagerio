import { useState, type FormEvent } from 'react'
import { Navigate, useLocation } from 'react-router'
import { afterSignIn, signInGuest, signInStaff, useSession, type GuestSignInError, type StaffSignInError } from '../../session'
import { Button, Display, Glass, Input, SegmentedToggle, TagBrand, Text, ThemeToggle, useTheme } from '../../ui'
import loginPhoto from './login-photo.webp'
import './login.css'

type Mode = 'guest' | 'team'

const GUEST_ERRORS: Record<GuestSignInError, string> = {
  not_found: 'We couldn’t find a current booking with this code and last name. Check both against your confirmation email.',
  too_many_attempts: 'Too many tries. Please wait a few minutes, then try again.',
  failed: 'Something went wrong on our side. Please try again.',
}

const STAFF_ERRORS: Record<StaffSignInError, string> = {
  invalid_credentials: 'This email and password don’t match.',
  no_access: 'This account has no access to Menagerio. Ask your team lead.',
  failed: 'Something went wrong on our side. Please try again.',
}

const COPY: Record<Mode, { eyebrow: string; heading: string; sub: string }> = {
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
}

/** Sign in: guests with booking code and last name, colleagues with their Arbio email. Design: design/screens/Login.dc.html */
export function LoginScreen() {
  const { loading, session } = useSession()
  const location = useLocation()
  const [mode, setMode] = useState<Mode>('guest')
  const { theme } = useTheme()

  if (loading) return null
  if (session?.role) {
    const from = (location.state as { from?: string } | null)?.from
    return <Navigate to={afterSignIn(session.role, from)} replace />
  }

  const copy = COPY[mode]
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexWrap: 'wrap' }}>
      <main
        className="login-main"
        style={{
          flex: '1 1 460px',
          padding: 'clamp(20px, 5vw, 56px)',
          display: 'flex',
          flexDirection: 'column',
          gap: 32,
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        {/* The photo, blurred and tinted behind the form (design: .backdrop + .backdrop-tint). */}
        <div
          aria-hidden="true"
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
        <div
          aria-hidden="true"
          style={{ position: 'absolute', inset: 0, background: 'var(--background)', opacity: theme === 'dark' ? 0.72 : 0.9 }}
        />
        <div style={{ position: 'relative', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="disp" style={{ fontSize: 32, letterSpacing: '-0.04em' }}>
            Arbio
          </span>
          <ThemeToggle />
        </div>

        <div style={{ position: 'relative', margin: 'auto 0', display: 'flex', flexDirection: 'column', gap: 28, width: '100%', maxWidth: 480 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <TagBrand style={{ alignSelf: 'flex-start' }}>{copy.eyebrow}</TagBrand>
            <Display size={64} as="h1">
              {copy.heading}
              <span style={{ color: 'var(--color-brand)' }}>.</span>
            </Display>
            <p style={{ margin: 0, fontSize: 18, lineHeight: 1.5, opacity: 0.75 }}>{copy.sub}</p>
          </div>

          <Glass style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 20 }}>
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
          </Glass>
        </div>

        <Text size="xs" tone="sec" style={{ position: 'relative' }}>
          © 2026 Arbio
        </Text>
      </main>

      <aside
        className="login-photo"
        role="img"
        aria-label="Whitewashed apartment terrace under a blue sky"
        style={{
          flex: '999 1 520px',
          minHeight: 520,
          margin: 12,
          borderRadius: 20,
          padding: 32,
          display: 'flex',
          alignItems: 'flex-end',
          color: '#fff',
          backgroundImage: `url(${loginPhoto})`,
          backgroundSize: 'cover',
          backgroundPosition: '30% 50%',
        }}
      >
        <Display size={48} as="p" style={{ maxWidth: 460, textShadow: '0 2px 20px rgba(0,0,0,.15)' }}>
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
    <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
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

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const result = await signInStaff(email, password)
    if (!result.ok) {
      setError(result.error)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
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
