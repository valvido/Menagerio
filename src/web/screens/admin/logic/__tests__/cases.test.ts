import { describe, expect, it } from 'vitest'
import { caseDueAt, casesForDesk, casesInProgress, needsYouQueue, overviewCounts } from '../cases'
import { aCase, aJob, AYLIN, GUEST_EXPERIENCE, LENA, NOW, PM_BERLIN } from './rows'

const needsYou = { status: 'needs_you' as const, needs_you_reason: 'guest_asked' as const, handover_note: 'Reset failed twice.' }

describe('when a case is due', () => {
  it.each([
    ['urgent: at once', 'urgent', '2026-11-28T17:00:00+01:00', '2026-11-28T17:00:00+01:00'],
    ['high: within 2 hours', 'high', '2026-11-28T17:00:00+01:00', '2026-11-28T19:00:00+01:00'],
    ['low: within 24 hours', 'low', '2026-11-28T17:00:00+01:00', '2026-11-29T17:00:00+01:00'],
    ['medium: by the end of the working day, 23:00 Berlin', 'medium', '2026-11-28T09:30:00+01:00', '2026-11-28T23:00:00+01:00'],
    ['medium after 23:00: by the next day at 23:00', 'medium', '2026-11-28T23:30:00+01:00', '2026-11-29T23:00:00+01:00'],
    ['medium in summer time keeps 23:00 Berlin', 'medium', '2026-07-01T10:00:00+02:00', '2026-07-01T23:00:00+02:00'],
  ] as const)('%s', (_, urgency, created, due) => {
    expect(caseDueAt({ urgency, created_at: created }).toISOString()).toBe(new Date(due).toISOString())
  })
})

describe('the Needs you queue', () => {
  it('holds only cases handed to a person, the most urgent first, then the earliest due', () => {
    const cases = [
      aCase({ id: 'C-1', ...needsYou, urgency: 'medium', created_at: '2026-11-28T08:00:00+01:00' }),
      aCase({ id: 'C-2', ...needsYou, urgency: 'high', created_at: '2026-11-28T17:30:00+01:00' }),
      aCase({ id: 'C-3', status: 'in_progress', urgency: 'urgent' }),
      aCase({ id: 'C-4', ...needsYou, urgency: 'urgent', created_at: '2026-11-28T17:50:00+01:00' }),
      aCase({ id: 'C-5', ...needsYou, urgency: 'high', created_at: '2026-11-28T16:00:00+01:00' }),
      aCase({ id: 'C-6', status: 'resolved', resolved_at: '2026-11-28T17:00:00+01:00' }),
      aCase({ id: 'C-7', ...needsYou, urgency: 'low', created_at: '2026-11-27T10:00:00+01:00' }), // due first, least urgent
    ]
    expect(needsYouQueue(cases).map((c) => c.id)).toEqual(['C-4', 'C-5', 'C-2', 'C-1', 'C-7'])
  })

  it('cases in progress and waiting on the guest are listed apart, without Needs you or resolved ones', () => {
    const cases = [
      aCase({ id: 'C-1', status: 'waiting_on_guest', urgency: 'low' }),
      aCase({ id: 'C-2', ...needsYou }),
      aCase({ id: 'C-3', status: 'in_progress', urgency: 'high' }),
      aCase({ id: 'C-4', status: 'resolved', resolved_at: '2026-11-28T17:00:00+01:00' }),
    ]
    expect(casesInProgress(cases).map((c) => c.id)).toEqual(['C-3', 'C-1'])
  })
})

describe('which cases a desk sees', () => {
  const cases = [aCase({ id: 'C-1' }), aCase({ id: 'C-2' }), aCase({ id: 'C-3' })]
  const jobs = [aJob({ id: 'J-1', handed_to_id: GUEST_EXPERIENCE }), aJob({ id: 'J-2', handed_to_id: PM_BERLIN })]
  const caseJobs = [
    { case_id: 'C-2', job_id: 'J-1', created_at: '' },
    { case_id: 'C-3', job_id: 'J-2', created_at: '' },
  ]

  it.each([
    ['Guest Communication sees every case', 'guest_communication', ['C-1', 'C-2', 'C-3']],
    ['Guest Experience sees the cases with a job handed to its team', 'guest_experience', ['C-2']],
    ['someone at no desk sees only cases handed to their team', null, ['C-2']],
  ] as const)('%s', (_, desk, ids) => {
    expect(casesForDesk(desk, GUEST_EXPERIENCE, { cases, jobs, caseJobs }).map((c) => c.id)).toEqual(ids)
  })
})

describe('overview counts', () => {
  it('counts open cases, Needs you, taken over, mine, and Needs you cases past due', () => {
    const cases = [
      aCase({ id: 'C-1', ...needsYou, urgency: 'urgent', created_at: '2026-11-28T17:00:00+01:00' }), // due 17:00: late
      aCase({ id: 'C-2', ...needsYou, urgency: 'low' }),
      aCase({ id: 'C-3', taken_over_by_id: AYLIN, taken_over_at: '2026-11-28T17:10:00+01:00' }),
      aCase({ id: 'C-4', taken_over_by_id: LENA, taken_over_at: '2026-11-28T17:10:00+01:00' }),
      aCase({ id: 'C-5', status: 'resolved', resolved_at: '2026-11-28T17:30:00+01:00', taken_over_by_id: AYLIN, taken_over_at: '2026-11-28T17:10:00+01:00' }),
    ]
    expect(overviewCounts(cases, AYLIN, NOW)).toEqual({ needsYou: 2, open: 4, withColleague: 2, mine: 1, overdue: 1 })
  })
})
