import { useEffect, useState, useSyncExternalStore } from 'react'
import { Route, Routes } from 'react-router'
import { send } from '../../api'
import { useSession } from '../../session'
import type { NavEntry } from '../../ui'
import { voice } from '../../voice'
import { ChatScreen } from './ChatScreen'
import { useGuestEvents, useMessages, useOffers, useRequests, useStay } from './data'
import { HomeScreen } from './HomeScreen'
import { createOutbox } from './outbox'
import { RequestScreen, RequestsScreen } from './RequestScreen'
import { VoiceScreen } from './VoiceScreen'

/**
 * The guest app under /stay: Your stay, Chat and Requests, on the phone, and
 * Voice (a call with the agent). Loads the guest's data once and keeps it live for all of them.
 */
export function StayScreen() {
  const { session } = useSession()
  const reservationId = session?.role === 'guest' ? session.reservationId : ''
  const stay = useStay()
  const messages = useMessages(reservationId)
  const events = useGuestEvents()
  const requests = useRequests(reservationId)
  const offers = useOffers()

  // Messages on their way outlive the Chat tab: a failed send still offers Try again when the guest comes back.
  const [outbox] = useState(() =>
    createOutbox({ send: (m) => send({ type: 'guest.said', reservationId, text: m.text, channel: m.channel ?? 'chat' }, { id: m.id }) }),
  )
  const pending = useSyncExternalStore(outbox.subscribe, outbox.pending)
  // Realtime brings the reply; load once more in case the connection missed it.
  const reloadMessages = messages.reload
  useEffect(() => outbox.onDelivered(reloadMessages), [outbox, reloadMessages])

  const open = (requests.value ?? []).filter((r) => r.status !== 'resolved').length
  const tabs: NavEntry[] = [
    { to: '/stay', label: 'Your stay', icon: 'key', end: true },
    { to: '/stay/chat', label: 'Chat', icon: 'chat' },
    { to: '/stay/requests', label: 'Requests', icon: 'cases', count: open || undefined, countTone: 'hl' },
  ]
  const loadingRequests = requests.loading && !requests.value
  // Nothing to show and the load failed: say so, rather than "nothing open".
  const requestsFailed = !requests.loading && requests.value === undefined && requests.error !== null
  const shared = { tabs, events: events.rows, requests: requests.value ?? [] }
  const requestProps = { ...shared, loading: loadingRequests, failed: requestsFailed, retry: requests.reload }
  // The guest's yes or no to an offer; null when it went through, otherwise why not.
  const answer = async (caseId: string, offerId: string, yes: boolean): Promise<string | null> => {
    try {
      const outcome = await send({ type: 'guest.answered', caseId, offerId, answer: yes ? 'yes' : 'no' })
      return outcome.refused ? outcome.refused.reason : null
    } catch {
      return 'Your answer did not go through. Please try again.'
    }
  }

  return (
    <Routes>
      <Route index element={<HomeScreen {...shared} stay={stay} />} />
      <Route
        path="chat"
        element={<ChatScreen {...shared} messages={messages} outbox={outbox} pending={pending} guestName={stay.stay?.guestFirstName ?? null} />}
      />
      <Route path="voice" element={<VoiceScreen messages={messages} events={events.rows} outbox={outbox} pending={pending} voice={voice} />} />
      <Route path="requests" element={<RequestsScreen {...requestProps} />} />
      <Route path="requests/:caseId" element={<RequestScreen {...requestProps} offers={offers.rows} answer={answer} />} />
    </Routes>
  )
}
