import { describe, expect, it } from 'vitest'
import { DEFAULT_FILTER, isOverdue, openByScope, workByTeam, type BoardFilter } from '../jobs'
import { aJob, GUEST_EXPERIENCE, LENA, NOW, PM_BERLIN } from './rows'

const PAST = '2026-11-28T17:00:00+01:00'
const LATER = '2026-11-28T20:00:00+01:00'
const SOPHIE = 'ee1603d1d91df0af67ac0065'

describe('overdue', () => {
  it.each([
    ['a job past its due time is overdue', { status: 'to_do', due_at: PAST }, true],
    ['a waiting job past its due time is overdue too', { status: 'waiting', due_at: PAST }, true],
    ['a done job is never overdue', { status: 'done', due_at: PAST }, false],
    ['a job due later is not overdue', { status: 'in_progress', due_at: LATER }, false],
    ['a job due this very moment is not overdue yet', { status: 'to_do', due_at: NOW.toISOString() }, false],
  ] as const)('%s', (_, job, overdue) => {
    expect(isOverdue(job, NOW)).toBe(overdue)
  })
})

describe('work by team', () => {
  const jobs = [
    aJob({ id: 'J-1', status: 'waiting', waiting_for: 'parts', due_at: LATER }),
    aJob({ id: 'J-2', status: 'to_do', due_at: LATER, held_by_id: SOPHIE }),
    aJob({ id: 'J-3', status: 'in_progress', due_at: PAST, held_by_id: SOPHIE }),
    aJob({ id: 'J-4', status: 'done', due_at: PAST, held_by_id: SOPHIE }),
    aJob({ id: 'J-5', status: 'to_do', due_at: '2026-11-28T19:00:00+01:00', scope: 'multi_unit', unit_resource_id: null, property_resource_id: 'bld-1' }),
    aJob({ id: 'J-6', handed_to_id: GUEST_EXPERIENCE, status: 'to_do', held_by_id: LENA }),
  ]
  const ids = (filter: BoardFilter) => workByTeam(jobs, filter, NOW).map((c) => [c.teamId, c.jobs.map((j) => j.id)])

  it('groups jobs by the team they are handed to, overdue first, then to do, in progress, waiting; done hidden', () => {
    expect(workByTeam(jobs, DEFAULT_FILTER, NOW)).toEqual([
      { teamId: PM_BERLIN, jobs: [jobs[2], jobs[4], jobs[1], jobs[0]], open: 4, overdue: 1, notTaken: 2 },
      { teamId: GUEST_EXPERIENCE, jobs: [jobs[5]], open: 1, overdue: 0, notTaken: 0 },
    ])
  })

  it.each([
    ['only overdue jobs', { scope: 'all', show: 'overdue' }, [[PM_BERLIN, ['J-3']], [GUEST_EXPERIENCE, []]]],
    ['only jobs nobody has taken yet', { scope: 'all', show: 'not_taken' }, [[PM_BERLIN, ['J-5', 'J-1']], [GUEST_EXPERIENCE, []]]],
    ['done jobs too, last', { scope: 'all', show: 'all' }, [[PM_BERLIN, ['J-3', 'J-5', 'J-2', 'J-1', 'J-4']], [GUEST_EXPERIENCE, ['J-6']]]],
    ['only multi-unit jobs, and a team without any keeps its column', { scope: 'multi_unit', show: 'open' }, [[PM_BERLIN, ['J-5']], [GUEST_EXPERIENCE, []]]],
  ] as const)('the filter shows %s', (_, filter, expected) => {
    expect(ids(filter)).toEqual(expected)
  })

  it('counts open jobs per scope for the filter chips, without done ones', () => {
    expect(openByScope(jobs)).toEqual({ reservation: 0, unit: 4, multi_unit: 1 })
  })
})
