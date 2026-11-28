// The guest app's live data, one hook per thing the screens show. Thin: the
// live module keeps rows current, the api module reads the stay.
import { useEffect, useState } from 'react'
import { ApiError, getStay, type GuestStay } from '../../api'
import { useLive, useLiveQuery } from '../../live'
import { supabase } from '../../session'
import type { RequestRow } from './requests.ts'
import { nextChangeAt } from './stay.ts'

/** The guest's guest-visible messages, oldest first. */
export const useMessages = (reservationId: string) =>
  useLive('messages', { filter: { reservation_resource_id: reservationId, visibility: 'guest' }, order: { column: 'created_at' } })

/** The guest-visible events on the guest's cases and their jobs (row-level security picks them), oldest first. */
export const useGuestEvents = () => useLive('events', { filter: { visibility: 'guest' }, order: { column: 'occurred_at' } })

/** The offers on the guest's requests (row-level security picks them), live. */
export const useOffers = () => useLive('offers', { order: { column: 'created_at' } })

/** The guest's own lock log, oldest first: their code at each door, a door we opened, a lock that did not answer (package 17). */
export const useLockLog = (reservationId: string) =>
  useLive('lock_log', { filter: { reservation_resource_id: reservationId }, order: { column: 'occurred_at' }, enabled: Boolean(reservationId) })

async function loadRequests(): Promise<RequestRow[]> {
  const { data, error } = await supabase.rpc('guest_requests')
  if (error) throw new Error(error.message)
  return data ?? []
}

/**
 * The guest's requests. Guests cannot subscribe to cases, so the list loads
 * again when a guest-visible event or one of their messages arrives (a new
 * message may open a new case).
 */
export const useRequests = (reservationId: string) =>
  useLiveQuery('guest-requests', loadRequests, [
    { table: 'events', filter: { visibility: 'guest' } },
    { table: 'messages', filter: { reservation_resource_id: reservationId } },
  ])

export type StayState = { stay: GuestStay | null; error: 'signed_out' | 'unavailable' | null; reload: () => void }

/** The guest's stay from GET /api/stay. Loads again when the codes start or end, and when the tab becomes visible. */
export function useStay(): StayState {
  const [stay, setStay] = useState<GuestStay | null>(null)
  const [error, setError] = useState<StayState['error']>(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let current = true
    getStay().then(
      (loaded) => {
        if (!current) return
        setStay(loaded)
        setError(null)
      },
      (e: unknown) => current && setError(e instanceof ApiError && e.reason === 'signed_out' ? 'signed_out' : 'unavailable'),
    )
    const onVisible = () => document.visibilityState === 'visible' && setVersion((v) => v + 1)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      current = false
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [version])

  useEffect(() => {
    const next = stay && nextChangeAt(stay)
    if (!stay || !next) return
    // Measured on the server's clock, which may stand still in a demo.
    const timer = setTimeout(() => setVersion((v) => v + 1), Date.parse(next) - Date.parse(stay.asOf) + 1000)
    return () => clearTimeout(timer)
  }, [stay])

  return { stay, error, reload: () => setVersion((v) => v + 1) }
}
