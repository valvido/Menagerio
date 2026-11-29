import { useState } from 'react'
import { signInDemoStaff, signInGuest } from '../../session'
import { Avatar, Button, Text } from '../../ui'

/**
 * One click into the app as a seeded demo person, locally and on Vercel. Uses
 * the demo accounts from supabase/seed_app.sql, whose password is public
 * there; the server lets them skip the SMS code (DEMO_SIGN_IN). The full list
 * of people is in jury-technical-documentation/demo-guide.md.
 */
type Persona =
  | { id: string; name: string; role: string; sees: string; kind: 'staff'; email: string }
  | { id: string; name: string; role: string; sees: string; kind: 'guest'; bookingCode: string; lastName: string }

const DEMO_PASSWORD = 'menagerio-demo'

const PERSONAS: Persona[] = [
  {
    id: 'operator',
    name: 'Aylin Demir',
    role: 'Operator · Guest Communication',
    sees: 'Admin dashboard: cases, takeovers, Playbook',
    kind: 'staff',
    email: 'aylin.demir@arbio.example',
  },
  {
    id: 'guest',
    name: 'Anna Zielińska',
    role: 'Guest · Lindenhof Loft 31, Berlin',
    sees: 'Guest app: her stay, chat, requests',
    kind: 'guest',
    bookingCode: '5147351108',
    lastName: 'zielinska',
  },
  {
    id: 'management',
    name: 'Jonas Albrecht',
    role: 'Property Management Berlin',
    sees: 'Management app: jobs, team board, decisions',
    kind: 'staff',
    email: 'jonas.albrecht@arbio.example',
  },
]

const ERRORS: Record<string, string> = {
  invalid_credentials: 'This demo account isn’t in the database. Run npm run db:reset.',
  no_access: 'This demo account has no role. Load data/ and run npm run db:reset.',
  not_found: 'This demo booking isn’t in the database. Load data/ and run npm run db:reset.',
  not_demo: 'Demo sign-in is switched off on this server (DEMO_SIGN_IN=off).',
  too_many_attempts: 'Too many tries. Reload the page and try again.',
  failed: 'Something went wrong on our side. Please try again.',
}

/** The demo person picker: choose one and you're signed in; the session change moves the page on. */
export function DemoSignIn({ onBack }: { onBack: () => void }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function pick(persona: Persona) {
    setBusy(persona.id)
    setError(null)
    const result = persona.kind === 'guest' ? await signInGuest(persona.bookingCode, persona.lastName) : await signInDemoStaff(persona.email, DEMO_PASSWORD)
    if (!result.ok) {
      setError(ERRORS[result.error] ?? ERRORS.failed)
      setBusy(null)
    }
  }

  return (
    <div className="login-form" style={{ display: 'flex', flexDirection: 'column' }}>
      <Text as="p" tone="sec" style={{ margin: 0 }}>
        Pick a person and you’re in, no password needed.
      </Text>
      <ul className="login-demo-list">
        {PERSONAS.map((persona) => (
          <li key={persona.id}>
            <Button variant="secondary" block className="login-demo-row" disabled={busy !== null} onClick={() => void pick(persona)}>
              <Avatar name={persona.name} />
              <span className="login-demo-text">
                <span className="login-demo-name">{persona.name}</span>
                <span className="login-demo-role">{persona.role}</span>
                <span className="login-demo-sees">{persona.sees}</span>
              </span>
              <span aria-hidden="true" className="login-demo-go">
                {busy === persona.id ? '…' : '→'}
              </span>
            </Button>
          </li>
        ))}
      </ul>
      {error && (
        <Text as="p" role="alert" style={{ margin: 0, color: 'var(--color-danger, #c0392b)' }}>
          {error}
        </Text>
      )}
      <Button variant="ghost" size="sm" onClick={onBack} disabled={busy !== null} style={{ alignSelf: 'flex-start' }}>
        ← Sign in normally
      </Button>
    </div>
  )
}
