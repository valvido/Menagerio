import { Route, Routes } from 'react-router'
import { signOut } from '../../session'
import { Button, Display, Mono, PhoneLayout, Text } from '../../ui'

/**
 * The owner app under /owner (Owner-Home, Owner-Consent), on the phone. A
 * placeholder until package 21 builds the home and the written consent.
 */
export function OwnerScreen() {
  return (
    <PhoneLayout
      header={
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
          <span style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span className="disp" style={{ fontSize: 20 }}>
              Arbio
            </span>
            <Mono size="sm" className="muted">
              Owner
            </Mono>
          </span>
          <Button size="sm" variant="ghost" onClick={() => void signOut()}>
            Sign out
          </Button>
        </div>
      }
    >
      <Routes>
        <Route
          index
          element={
            <section style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <Display size={24} as="h1">
                Your flats
              </Display>
              <Text tone="sec">What needs your written OK, and what is for your information, comes here.</Text>
            </section>
          }
        />
      </Routes>
    </PhoneLayout>
  )
}
