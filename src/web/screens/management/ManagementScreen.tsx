import { signOut, useSession } from '../../session'
import { Button, Display, Text } from '../../ui'

/** Placeholder for the management screens; the management package replaces it. */
export function ManagementScreen() {
  const { session } = useSession()
  return (
    <main style={{ padding: 'clamp(20px, 5vw, 48px)', display: 'flex', flexDirection: 'column', gap: 16, alignItems: 'flex-start' }}>
      <Display size={48} as="h1">
        Management app
      </Display>
      <Text tone="sec">{describe(session)}</Text>
      <Button onClick={() => void signOut()}>Sign out</Button>
    </main>
  )
}

function describe(session: ReturnType<typeof useSession>['session']) {
  if (session?.role === 'guest') return `Reservation ${session.reservationId}`
  if (session?.role === 'admin' || session?.role === 'management') return `Signed in as ${session.email ?? session.personId}`
  return ''
}
