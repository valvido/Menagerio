import { Route, Routes } from 'react-router'
import { signOut } from '../../session'
import { Button, DeskLayout, type NavEntry } from '../../ui'
import { CalendarScreen } from './CalendarScreen'
import { MovesScreen } from './MovesScreen'
import { DemoLauncher } from '../../demo'

const NAV: NavEntry[] = [
  { to: '/central-ops', label: 'Calendar', icon: 'clock', end: true },
  { to: '/central-ops/moves', label: 'Moves', icon: 'forward' },
]

/**
 * The Central Ops app under /central-ops (COps-Calendar), for Felix and his
 * team. Moves (/central-ops/moves): choose the one option a guest who must
 * leave their flat is offered. Calendar (/central-ops): every flat and booking,
 * double bookings, relocations and Relocate (package 19).
 */
export function CentralOpsScreen() {
  return (
    <DeskLayout nav={NAV} team="Central Ops" tools={
        <>
          <DemoLauncher />
          <Button size="sm" variant="ghost" onClick={() => void signOut()}>
            Sign out
          </Button>
        </>
      }>
      <Routes>
        <Route path="moves" element={<MovesScreen />} />
        <Route path="moves/:jobId" element={<MovesScreen />} />
        <Route index element={<CalendarScreen />} />
      </Routes>
    </DeskLayout>
  )
}
