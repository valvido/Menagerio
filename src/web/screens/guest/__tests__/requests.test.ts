import { describe, expect, it } from 'vitest'
import { eventsOf, requestStatus, requestSteps, sortRequests, type RequestEvent, type RequestRow } from '../requests.ts'

const request = (id: string, status: RequestRow['status'], created_at: string, extra: Partial<RequestRow> = {}): RequestRow => ({
  id,
  guest_title: 'Can’t get into the apartment',
  status,
  created_at,
  guest_confirmed_at: null as unknown as string,
  resolved_at: null as unknown as string,
  ...extra,
})
const event = (id: number, case_id: string | null, guest_line: string, occurred_at: string, extra: Partial<RequestEvent> = {}): RequestEvent => ({
  id,
  case_id,
  job_id: case_id ? null : 'J-5120',
  guest_line,
  occurred_at,
  visibility: 'guest',
  ...extra,
})

const DOOR = request('C-2041', 'in_progress', '2026-11-28T23:47:00+01:00')
const OLD = request('C-2040', 'resolved', '2026-11-28T12:00:00+01:00', { resolved_at: '2026-11-28T13:00:00+01:00' })

describe('a request’s status for the guest', () => {
  it.each([
    ['in_progress', 'In progress'],
    ['waiting_on_guest', 'Waiting for you'],
    ['needs_you', 'A colleague is on it'],
    ['resolved', 'Done'],
  ] as const)('%s reads as "%s"', (status, label) => {
    expect(requestStatus(status).label).toBe(label)
  })

  it('lists open requests first, newest first', () => {
    const newerOpen = request('C-2042', 'waiting_on_guest', '2026-11-29T08:00:00+01:00')
    expect(sortRequests([OLD, DOOR, newerOpen]).map((r) => r.id)).toEqual(['C-2042', 'C-2041', 'C-2040'])
  })

  it('an open request: what the guest said, each update, the latest one current, then All done to come', () => {
    const events = [event(2, 'C-2041', 'Door opened remotely', '2026-11-28T23:48:00+01:00'), event(1, 'C-2041', 'We’re checking the lock', '2026-11-28T23:47:10+01:00')]
    expect(requestSteps(DOOR, eventsOf(DOOR, [DOOR], events))).toEqual([
      { title: 'You told us', detail: 'Can’t get into the apartment', at: '2026-11-28T23:47:00+01:00', state: 'done' },
      { title: 'We’re checking the lock', at: '2026-11-28T23:47:10+01:00', state: 'done' },
      { title: 'Door opened remotely', at: '2026-11-28T23:48:00+01:00', state: 'now' },
      { title: 'All done', detail: 'We’ll check in with you', at: null, state: 'todo' },
    ])
  })

  it('a resolved request has every step done', () => {
    expect(requestSteps(OLD, []).map((s) => s.state)).toEqual(['done', 'done'])
  })

  it('an update on a job alone goes with the newest open request, not an old one', () => {
    const jobUpdate = event(3, null, 'Sophie is on her way with new batteries', '2026-11-28T23:55:00+01:00')
    const all = [DOOR, OLD]
    expect([eventsOf(DOOR, all, [jobUpdate]).length, eventsOf(OLD, all, [jobUpdate]).length]).toEqual([1, 0])
  })

  it('leaves out internal events and events of other requests', () => {
    const events = [
      event(4, 'C-2041', 'Battery critical', '2026-11-28T18:30:00+01:00', { visibility: 'internal' }),
      event(5, 'C-2040', 'Towels brought', '2026-11-28T12:30:00+01:00'),
    ]
    expect(eventsOf(DOOR, [DOOR, OLD], events)).toEqual([])
  })
})
