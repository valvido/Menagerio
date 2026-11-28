import { Route, Routes } from 'react-router'
import { signOut } from '../../session'
import { Button, Display, DeskLayout, Text, type NavEntry } from '../../ui'

const NAV: NavEntry[] = [{ to: '/central-ops', label: 'Calendar', icon: 'clock', end: true }]

/**
 * The Central Ops app under /central-ops (COps-Calendar), for Felix and his
 * team. A placeholder until package 19 builds the calendar and relocations.
 */
export function CentralOpsScreen() {
  return (
    <DeskLayout nav={NAV} team="Central Ops">
      <Routes>
        <Route
          index
          element={
            <section style={{ padding: 28, display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'flex-start' }}>
              <Display size={32} as="h1">
                Calendar
              </Display>
              <Text tone="sec">Every flat and booking, double bookings and relocations come here.</Text>
              <Button variant="ghost" onClick={() => void signOut()}>
                Sign out
              </Button>
            </section>
          }
        />
      </Routes>
    </DeskLayout>
  )
}
