import { useMemo, useState, useSyncExternalStore } from 'react'
import { Route, Routes } from 'react-router'
import { send, useServerNow } from '../../api'
import { useSession } from '../../session'
import { voice } from '../../voice'
import { arrivalOf } from './arrival'
import { ChatScreen } from './ChatScreen'
import { useGuestEvents, useLockLog, useMessages, useOffers, useRequests, useStay } from './data'
import { HomeScreen } from './HomeScreen'
import { GuestTopBar, type GuestSection } from './GuestTopBar'
import './guest.css'
import { createOutbox } from './outbox'
import { RequestScreen, RequestsScreen } from './RequestScreen'
import { VoiceScreen } from './VoiceScreen'

/** How long a sent message waits for the chat to load its answer before it counts as sent anyway. */
const AFTER_SEND_LOAD_MS = 5000

/**
 * The guest app under /stay: Stay, Chat and Requests (a pill switch in the top bar), and
 * Voice (talking to the agent, full screen). Loads the guest's data once and keeps it live for all of them.
 */
export function StayScreen() {
  const { session } = useSession()
  const reservationId = session?.role === 'guest' ? session.reservationId : ''
  const stay = useStay()
  const messages = useMessages(reservationId)
  const events = useGuestEvents()
  const requests = useRequests(reservationId)
  const offers = useOffers()
  const lockLog = useLockLog(reservationId)
  const now = useServerNow()
  const steps = stay.stay?.checkInSteps
  const arrival = useMemo(
    () => (steps ? arrivalOf({ steps, log: lockLog.rows, events: events.rows, requests: requests.value ?? [], now }) : null),
    [steps, lockLog.rows, events.rows, requests.value, now],
  )

  // Messages on their way outlive the Chat tab: a failed send still offers Try again when the guest comes back.
  // Realtime brings the reply; the chat loads once more before a message counts as sent, in case the connection
  // missed it or is slower than the request: the screens say the agent is thinking until the answer is really there.
  // messages.reload always reaches the current loader, so the one from the first render serves for good.
  const reloadMessages = messages.reload
  const [outbox] = useState(() =>
    createOutbox({
      send: (m) => send({ type: 'guest.said', reservationId, text: m.text, channel: m.channel ?? 'chat', ...(m.photos?.length ? { photos: m.photos } : {}) }, { id: m.id }),
      // A load that hangs does not keep the guest waiting for ever.
      afterSend: () => Promise.race([reloadMessages(), new Promise((resolve) => setTimeout(resolve, AFTER_SEND_LOAD_MS))]),
    }),
  )
  const pending = useSyncExternalStore(outbox.subscribe, outbox.pending)

  const open = (requests.value ?? []).filter((r) => r.status !== 'resolved').length
  const sections: GuestSection[] = [
    { to: '/stay', label: 'Stay', end: true },
    { to: '/stay/chat', label: 'Chat' },
    { to: '/stay/requests', label: 'Requests', count: open || undefined },
  ]
  const guestName = stay.stay?.guestFirstName ?? null
  const top = <GuestTopBar sections={sections} guestName={guestName} />
  const loadingRequests = requests.loading && !requests.value
  // Nothing to show and the load failed: say so, rather than "nothing open".
  const requestsFailed = !requests.loading && requests.value === undefined && requests.error !== null
  const shared = { top, events: events.rows, requests: requests.value ?? [] }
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
      <Route index element={<HomeScreen {...shared} stay={stay} arrival={arrival} />} />
      <Route
        path="chat"
        element={<ChatScreen {...shared} messages={messages} outbox={outbox} pending={pending} />}
      />
      <Route path="voice" element={<VoiceScreen messages={messages} events={events.rows} outbox={outbox} pending={pending} voice={voice} guestName={guestName} />} />
      <Route path="requests" element={<RequestsScreen {...requestProps} />} />
      <Route path="requests/:caseId" element={<RequestScreen {...requestProps} offers={offers.rows} answer={answer} />} />
    </Routes>
  )
}
