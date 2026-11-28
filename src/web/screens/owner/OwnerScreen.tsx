import { Route, Routes } from 'react-router'
import { useServerNow } from '../../api'
import { signOut } from '../../session'
import { Button, Mono, PhoneLayout, Tag } from '../../ui'
import { useOwnerData } from './data'
import { monthOf } from './logic'
import { OwnerConsent } from './OwnerConsent'
import { OwnerHome } from './OwnerHome'
import './owner.css'

/**
 * The owner app under /owner, on the phone (Owner-Home, Owner-Consent): what
 * needs the owner's written OK, what is for their information, their month,
 * and their contact in Property Management. `/owner/consent/:jobId` is one
 * consent request.
 */
export function OwnerScreen() {
  const now = useServerNow()
  const month = monthOf(now)
  const owner = useOwnerData(month.day)

  return (
    <Routes>
      <Route
        index
        element={
          <PhoneLayout
            header={
              <div className="ow-between" style={{ width: '100%' }}>
                <span className="disp" style={{ fontSize: 24, letterSpacing: '-0.04em' }}>
                  Arbio
                </span>
                <span className="ow-row-8">
                  <Tag>Owner</Tag>
                  <Button size="sm" variant="ghost" onClick={() => void signOut()}>
                    Sign out
                  </Button>
                </span>
              </div>
            }
          >
            <OwnerHome owner={owner} now={now} monthName={month.name} />
          </PhoneLayout>
        }
      />
      <Route path="consent/:jobId" element={<OwnerConsent owner={owner} />} />
      <Route
        path="*"
        element={
          <PhoneLayout>
            <Mono size="sm" className="muted" style={{ padding: 16 }}>
              Nothing here.
            </Mono>
          </PhoneLayout>
        }
      />
    </Routes>
  )
}
