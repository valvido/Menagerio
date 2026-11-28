// A guest's requests and how far each one is: their cases, as guests may see
// them, and the guest-visible events on them. Pure: no React, no I/O.
import type { Database } from '../../../domain/db.types.ts'
import type { EventRow } from './chat.ts'

export type RequestRow = Database['public']['Functions']['guest_requests']['Returns'][number]
/** An offer on one of the guest's requests: a move, a hotel or a refund, to say yes or no to. */
export type OfferRow = Database['public']['Tables']['offers']['Row']
export type RequestEvent = EventRow & { case_id: string | null; job_id: string | null }

export type RequestStep = { title: string; detail?: string; at: string | null; state: 'done' | 'now' | 'todo' }

/** A case status in the guest's words. "Needs you" is Guest Communication's queue, not the guest's business. */
export function requestStatus(status: RequestRow['status']): { label: string; tone: 'progress' | 'wait' | 'done' } {
  switch (status) {
    case 'resolved':
      return { label: 'Done', tone: 'done' }
    case 'waiting_on_guest':
      return { label: 'Waiting for you', tone: 'wait' }
    case 'needs_you':
      return { label: 'A colleague is on it', tone: 'progress' }
    default:
      return { label: 'In progress', tone: 'progress' }
  }
}

/** Open requests first, newest first within each group. */
export function sortRequests(requests: readonly RequestRow[]): RequestRow[] {
  return [...requests].sort(
    (a, b) => Number(a.status === 'resolved') - Number(b.status === 'resolved') || Date.parse(b.created_at) - Date.parse(a.created_at),
  )
}

/**
 * The guest-visible events of one request, oldest first. Guests cannot read
 * which jobs serve which case, so an event on a job alone (the cleaner is on
 * the way) goes with the newest open request, the one it most likely serves.
 */
export function eventsOf(request: RequestRow, requests: readonly RequestRow[], events: readonly RequestEvent[]): RequestEvent[] {
  const newestOpen = sortRequests(requests).find((r) => r.status !== 'resolved')
  return events
    .filter((e) => e.visibility === 'guest' && e.guest_line)
    .filter((e) => e.case_id === request.id || (e.case_id === null && newestOpen?.id === request.id))
    .sort((a, b) => Date.parse(a.occurred_at) - Date.parse(b.occurred_at))
}

/**
 * The steps on a request's status: what the guest told us, each update since,
 * and "All done" at the end. The latest update is the current step while the
 * request is open.
 */
export function requestSteps(request: RequestRow, events: readonly RequestEvent[]): RequestStep[] {
  const resolved = request.status === 'resolved'
  const steps: RequestStep[] = [
    { title: 'You told us', detail: request.guest_title ?? undefined, at: request.created_at, state: 'done' },
    ...events.map((e): RequestStep => ({ title: e.guest_line!, at: e.occurred_at, state: 'done' })),
  ]
  if (!resolved) steps[steps.length - 1].state = 'now'
  steps.push({
    title: 'All done',
    detail: resolved ? undefined : 'We’ll check in with you',
    at: resolved ? request.resolved_at : null,
    state: resolved ? 'done' : 'todo',
  })
  return steps
}

/** The line that says where a request stands now: its latest update, or what the guest told us. */
export function latestLine(request: RequestRow, events: readonly RequestEvent[]): string {
  const last = events[events.length - 1]
  return last?.guest_line ?? request.guest_title ?? 'We’re on it'
}

/** The one offer on a request the guest has to answer, if any (one at a time: src/domain/moves). */
export function openOfferOn(caseId: string, offers: readonly OfferRow[]): OfferRow | null {
  return offers.find((o) => o.case_id === caseId && o.status === 'open') ?? null
}
