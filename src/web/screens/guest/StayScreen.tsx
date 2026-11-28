import { Route, Routes } from 'react-router'
import { useSession } from '../../session'
import type { NavEntry } from '../../ui'
import { ChatScreen } from './ChatScreen'
import { useGuestEvents, useMessages, useRequests, useStay } from './data'
import { HomeScreen } from './HomeScreen'
import { RequestScreen, RequestsScreen } from './RequestScreen'

/**
 * The guest app under /stay: Your stay, Chat and Requests, on the phone.
 * Loads the guest's data once and keeps it live for all three tabs.
 */
export function StayScreen() {
  const { session } = useSession()
  const reservationId = session?.role === 'guest' ? session.reservationId : ''
  const stay = useStay()
  const messages = useMessages(reservationId)
  const events = useGuestEvents()
  const requests = useRequests(reservationId)

  const open = (requests.value ?? []).filter((r) => r.status !== 'resolved').length
  const tabs: NavEntry[] = [
    { to: '/stay', label: 'Your stay', icon: 'key', end: true },
    { to: '/stay/chat', label: 'Chat', icon: 'chat' },
    { to: '/stay/requests', label: 'Requests', icon: 'cases', count: open || undefined, countTone: 'hl' },
  ]
  const loadingRequests = requests.loading && !requests.value
  const shared = { tabs, events: events.rows, requests: requests.value ?? [] }

  return (
    <Routes>
      <Route index element={<HomeScreen {...shared} stay={stay} />} />
      <Route
        path="chat"
        element={<ChatScreen {...shared} messages={messages} reservationId={reservationId} guestName={stay.stay?.guestFirstName ?? null} />}
      />
      <Route path="requests" element={<RequestsScreen {...shared} loading={loadingRequests} />} />
      <Route path="requests/:caseId" element={<RequestScreen {...shared} loading={loadingRequests} />} />
    </Routes>
  )
}
