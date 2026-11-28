import { Route, Routes } from 'react-router'
import { signOut } from '../../session'
import { Button, Display, DeskLayout, Text, type NavEntry } from '../../ui'
import { MovesScreen } from './MovesScreen'
import { DemoLauncher } from '../../demo'

const NAV: NavEntry[] = [
  { to: '/central-ops', label: 'Calendar', icon: 'clock', end: true },
  { to: '/central-ops/moves', label: 'Moves', icon: 'forward' },
]

/**
 * The Central Ops app under /central-ops (COps-Calendar), for Felix and his
 * team. Moves (/central-ops/moves): choose the one option a guest who must
 * leave their flat is offered. The calendar is a placeholder until package 19.
 */
export function CentralOpsScreen() {
  return (
    <DeskLayout nav={NAV} team="Central Ops" tools={<DemoLauncher />}>
      <Routes>
        <Route path="moves" element={<MovesScreen />} />
        <Route path="moves/:jobId" element={<MovesScreen />} />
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
