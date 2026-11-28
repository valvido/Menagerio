import { Route, Routes } from 'react-router'
import { signOut } from '../../session'
import { Button, Display, DeskLayout, Text, type NavEntry } from '../../ui'
import { DemoLauncher } from '../../demo'

const NAV: NavEntry[] = [{ to: '/finops', label: 'Payments', icon: 'jobs', end: true }]

/**
 * The FinOps desk under /finops (Fin-Desk), for Nadia. A placeholder until
 * package 20 builds payments, refunds, deposit claims and company invoices.
 */
export function FinOpsScreen() {
  return (
    <DeskLayout nav={NAV} team="FinOps" tools={<DemoLauncher />}>
      <Routes>
        <Route
          index
          element={
            <section style={{ padding: 28, display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'flex-start' }}>
              <Display size={32} as="h1">
                Money things to close
              </Display>
              <Text tone="sec">Payments, refunds to pay, deposit claims and company invoices come here.</Text>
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
