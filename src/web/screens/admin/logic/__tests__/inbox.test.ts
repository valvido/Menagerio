import { describe, expect, it } from 'vitest'
import type { DoubleBookingAlert } from '../doubleBookings'
import { inboxCount, lateJobsFor, urgentItems } from '../inbox'
import { aCase, aJob, NOW, PM_BERLIN } from './rows'

const PM_VIENNA = 'pm-vienna'
const late = (id: string, due: string, team = PM_BERLIN) => aJob({ id, status: 'to_do', due_at: due, handed_to_id: team })
const DOUBLE: DoubleBookingAlert = {
  id: 'db-1',
  unitId: 'u-1',
  unitName: 'Kanalblick Work and Stay',
  nightsFrom: '2026-12-04',
  nightsTo: '2026-12-06',
  guideDay: '2026-12-01',
  bookings: [],
  movesGuestName: 'Robert Kline',
}
const keys = (items: { key: string }[]) => items.map((i) => i.key)

describe('the Urgent tab', () => {
  it('lists urgent cases first, then double bookings, then overdue tickets, the longest overdue first', () => {
    const items = urgentItems({
      cases: [
        aCase({ id: 'C-1', status: 'needs_you', urgency: 'urgent', created_at: '2026-11-28T17:50:00+01:00' }),
        aCase({ id: 'C-2', status: 'needs_you', urgency: 'low', created_at: '2026-11-28T17:00:00+01:00' }),
        aCase({ id: 'C-3', status: 'in_progress', urgency: 'urgent' }),
      ],
      jobs: [late('J-2', '2026-11-28T17:00:00+01:00'), late('J-1', '2026-11-28T09:00:00+01:00'), aJob({ id: 'J-3', status: 'done', due_at: '2026-11-28T09:00:00+01:00' })],
      caseJobs: [{ case_id: 'C-9', job_id: 'J-1' } as never],
      doubleBookings: [DOUBLE],
      desk: 'guest_communication',
      teamId: 'gc',
      now: NOW,
    })
    expect(keys(items)).toEqual(['case:C-1', 'double:db-1', 'job:J-1', 'job:J-2'])
    expect(items.find((i) => i.key === 'job:J-1')).toMatchObject({ caseId: 'C-9' })
    expect(items.find((i) => i.key === 'job:J-2')).toMatchObject({ caseId: null })
  })

  it('a desk other than Guest Communication follows only its own team’s overdue tickets', () => {
    const jobs = [late('J-1', '2026-11-28T09:00:00+01:00', PM_BERLIN), late('J-2', '2026-11-28T10:00:00+01:00', PM_VIENNA)]
    expect(lateJobsFor(jobs, 'guest_experience', PM_VIENNA, NOW).map((j) => j.id)).toEqual(['J-2'])
    expect(lateJobsFor(jobs, 'guest_communication', 'gc', NOW).map((j) => j.id)).toEqual(['J-1', 'J-2'])
  })

  it('a ticket due later today is not urgent yet', () => {
    expect(lateJobsFor([late('J-1', '2026-11-28T20:00:00+01:00')], 'guest_communication', 'gc', NOW)).toEqual([])
  })
})

describe('the Inbox count', () => {
  it('adds the tickets and double bookings to the cases waiting for a person, without counting an urgent case twice', () => {
    const urgent = urgentItems({
      cases: [aCase({ id: 'C-1', status: 'needs_you', urgency: 'urgent' })],
      jobs: [late('J-1', '2026-11-28T09:00:00+01:00')],
      caseJobs: [],
      doubleBookings: [DOUBLE],
      desk: 'guest_communication',
      teamId: 'gc',
      now: NOW,
    })
    expect(inboxCount(1, urgent)).toBe(3)
  })
})
