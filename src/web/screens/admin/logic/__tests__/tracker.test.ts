import { describe, expect, it } from 'vitest'
import type { CaseJobRow, CaseRow, JobRow } from '../cases'
import {
  ALL_CURRENT,
  boardColumns,
  caseProgress,
  caseStage,
  filterCases,
  filterChoices,
  openCaseCount,
  trackCases,
  withGroups,
  type Building,
  type StayPlace,
  type TrackerInput,
} from '../tracker'
import { aCase, aJob, AYLIN, GUEST_EXPERIENCE, LENA, NOW, PM_BERLIN } from './rows'

const ANNA = 'rsv-3eeb36b503f1'
const CAMILLE = 'rsv-02979f46a940'
const DANIEL = 'rsv-198d6c3f0eda'
const LINDENHOF_BACK = 'bld-650cdd7b0c00'
const LINDENHOF_FRONT = 'bld-c4dd6b9eba2c'
const BUILDINGS: Building[] = [
  { id: LINDENHOF_BACK, pmsId: '7001.7101.7202', name: 'Lindenhof', ref: 'BLD-9012' },
  { id: LINDENHOF_FRONT, pmsId: '7001.7101.7201', name: 'Lindenhof', ref: 'BLD-9011' },
]
const STAYS = new Map<string, StayPlace>([
  [ANNA, { guestName: 'Anna Zielińska', bookingCode: '5147351108', unitId: 'unt-a80ad179fd0b', unitName: 'Lindenhof Loft 31', buildingPmsId: '7001.7101.7202' }],
  [CAMILLE, { guestName: 'Camille Moreau', bookingCode: 'HMW3M7A4R4', unitId: 'unt-f781c5368a2e', unitName: 'Lindenhof Garden Flat 02', buildingPmsId: '7001.7101.7202' }],
  [DANIEL, { guestName: 'Daniel Okafor', bookingCode: 'HM8Q2KX9PL', unitId: 'unt-04d1cfc2733a', unitName: 'Lindenhof Studio 11', buildingPmsId: '7001.7101.7201' }],
])

const link = (case_id: string, job_id: string): CaseJobRow => ({ case_id, job_id, created_at: '2026-11-28T10:00:00+01:00' })
const input = (cases: CaseRow[], jobs: JobRow[] = [], caseJobs: CaseJobRow[] = []): TrackerInput => ({ cases, jobs, caseJobs, stays: STAYS, buildings: BUILDINGS, now: NOW })
const stageOf = (c: CaseRow, jobs: JobRow[] = []) => caseStage(c, jobs, NOW)

describe('the stage of a case', () => {
  it.each([
    ['a case the agent is still organising, with no job', aCase({ id: 'C-1' }), [], 'agent'],
    ['a job opened but not taken up by the team yet (waiting for a decision)', aCase({ id: 'C-1' }), [aJob({ id: 'J-1', status: 'waiting', waiting_for: 'decision' })], 'agent'],
    ['a job someone in the team holds', aCase({ id: 'C-1' }), [aJob({ id: 'J-1', held_by_id: LENA })], 'team'],
    ['a technician booked for a time', aCase({ id: 'C-1' }), [aJob({ id: 'J-1', booked_for: '2026-11-28T16:00:00+01:00' })], 'team'],
    ['a job in progress', aCase({ id: 'C-1' }), [aJob({ id: 'J-1', status: 'in_progress' })], 'team'],
    ['only a cancelled job, even one that was taken', aCase({ id: 'C-1' }), [aJob({ id: 'J-1', status: 'cancelled', held_by_id: LENA })], 'agent'],
    ['the agent handed it to a person', aCase({ id: 'C-1', status: 'needs_you', needs_you_reason: 'guest_asked' }), [aJob({ id: 'J-1', held_by_id: LENA })], 'needs_you'],
    ['a colleague holds the conversation', aCase({ id: 'C-1', taken_over_by_id: AYLIN }), [aJob({ id: 'J-1', held_by_id: LENA })], 'needs_you'],
    ['every job done, the guest has not confirmed', aCase({ id: 'C-1', status: 'waiting_on_guest' }), [aJob({ id: 'J-1', status: 'done' })], 'guest'],
    ['resolved this morning', aCase({ id: 'C-1', status: 'resolved', resolved_at: '2026-11-28T09:00:00+01:00' }), [], 'resolved_today'],
    ['resolved just after midnight Berlin time', aCase({ id: 'C-1', status: 'resolved', resolved_at: '2026-11-27T23:30:00Z' }), [], 'resolved_today'],
    ['resolved yesterday evening', aCase({ id: 'C-1', status: 'resolved', resolved_at: '2026-11-27T22:30:00+01:00' }), [], 'resolved'],
    ['resolved, and a colleague had taken it over', aCase({ id: 'C-1', status: 'resolved', taken_over_by_id: AYLIN, resolved_at: '2026-11-28T17:00:00+01:00' }), [], 'resolved_today'],
  ] as [string, CaseRow, JobRow[], string][])('%s', (_, c, jobs, stage) => {
    expect(stageOf(c, jobs)).toBe(stage)
  })

  it('follows Anna through S01: agent, team booked, asks for a person, taken over, handed back, repair checked, confirmed', () => {
    const open = aJob({ id: 'J-1', status: 'waiting', waiting_for: 'decision' })
    const booked = { ...open, status: 'in_progress' as const, waiting_for: null, held_by_id: LENA, booked_for: '2026-11-28T16:00:00+01:00' }
    const checked = { ...booked, status: 'done' as const }
    const anna = aCase({ id: 'C-1' })
    expect([
      stageOf(anna, [open]),
      stageOf(anna, [booked]),
      stageOf({ ...anna, status: 'needs_you', needs_you_reason: 'guest_asked' }, [booked]),
      stageOf({ ...anna, taken_over_by_id: AYLIN }, [booked]),
      stageOf(anna, [booked]),
      stageOf({ ...anna, status: 'waiting_on_guest' }, [checked]),
      stageOf({ ...anna, status: 'resolved', guest_confirmed_at: '2026-11-28T17:50:00+01:00', resolved_at: '2026-11-28T17:50:00+01:00' }, [checked]),
    ]).toEqual(['agent', 'team', 'needs_you', 'needs_you', 'team', 'guest', 'resolved_today'])
  })
})

describe('the progress the guest sees', () => {
  const states = (c: CaseRow, jobs: JobRow[] = []) => caseProgress(c, jobs).map((s) => s.state)

  it.each([
    ['just reported, a job opened', aCase({ id: 'C-1' }), [aJob({ id: 'J-1' })], ['done', 'now', 'todo', 'todo', 'todo']],
    ['technician booked', aCase({ id: 'C-1' }), [aJob({ id: 'J-1', status: 'in_progress', booked_for: '2026-11-28T16:00:00+01:00', stage: 'accepted' })], ['done', 'done', 'now', 'todo', 'todo']],
    ['someone is on the way', aCase({ id: 'C-1' }), [aJob({ id: 'J-1', held_by_id: LENA, stage: 'en_route' })], ['done', 'done', 'done', 'now', 'todo']],
    ['one of two jobs done is not fixed yet', aCase({ id: 'C-1' }), [aJob({ id: 'J-1', status: 'done' }), aJob({ id: 'J-2', held_by_id: LENA, stage: 'on_site' })], ['done', 'done', 'done', 'now', 'todo']],
    ['fixed, waiting for the guest', aCase({ id: 'C-1', status: 'waiting_on_guest' }), [aJob({ id: 'J-1', status: 'done' })], ['done', 'done', 'done', 'done', 'now']],
    ['a cancelled job does not hold back fixed', aCase({ id: 'C-1', status: 'waiting_on_guest' }), [aJob({ id: 'J-1', status: 'done' }), aJob({ id: 'J-2', status: 'cancelled' })], ['done', 'done', 'done', 'done', 'now']],
    ['confirmed and resolved', aCase({ id: 'C-1', status: 'resolved', guest_confirmed_at: '2026-11-28T17:00:00+01:00' }), [aJob({ id: 'J-1', status: 'done' })], ['done', 'done', 'done', 'done', 'done']],
    ['no team needed: the team steps are skipped', aCase({ id: 'C-1' }), [], ['done', 'skipped', 'skipped', 'now', 'todo']],
    ['only a cancelled job: no team needed', aCase({ id: 'C-1' }), [aJob({ id: 'J-1', status: 'cancelled' })], ['done', 'skipped', 'skipped', 'now', 'todo']],
    ['closed by a colleague without confirmation: nothing is current', aCase({ id: 'C-1', status: 'resolved' }), [], ['done', 'skipped', 'skipped', 'done', 'todo']],
  ] as [string, CaseRow, JobRow[], string[]][])('%s', (_, c, jobs, expected) => {
    expect(states(c, jobs)).toEqual(expected)
  })
})

describe('every case on the tracker', () => {
  it('shows guest, unit, building, owner, last change and its jobs as chips, open and overdue first', () => {
    const c = aCase({ id: 'C-1', reservation_resource_id: ANNA, taken_over_by_id: AYLIN, urgency: 'urgent', updated_at: '2026-11-28T17:05:00+01:00' })
    const jobs = [
      aJob({ id: 'J-done', status: 'done', handed_to_id: GUEST_EXPERIENCE, due_at: '2026-11-28T12:00:00+01:00', updated_at: '2026-11-28T17:30:00+01:00' }),
      aJob({ id: 'J-late', due_at: '2026-11-28T17:00:00+01:00', title: 'Bring a heater' }),
      aJob({ id: 'J-gone', status: 'cancelled', due_at: '2026-11-28T11:00:00+01:00' }),
    ]
    const [tracked] = trackCases(input([c], jobs, jobs.map((j) => link('C-1', j.id))))
    expect(tracked).toEqual({
      id: 'C-1',
      title: 'Heating off',
      urgency: 'urgent',
      stage: 'needs_you',
      owner: { kind: 'colleague', personId: AYLIN },
      needsYouReason: null,
      reservationId: ANNA,
      guestName: 'Anna Zielińska',
      bookingCode: '5147351108',
      unitId: 'unt-a80ad179fd0b',
      unitName: 'Lindenhof Loft 31',
      buildingId: LINDENHOF_BACK,
      openedAt: c.created_at,
      lastChangeAt: '2026-11-28T17:30:00+01:00',
      tickets: [
        { id: 'J-late', teamId: PM_BERLIN, title: 'Bring a heater', status: 'to_do', dueAt: '2026-11-28T17:00:00+01:00', overdue: true, shared: false },
        { id: 'J-done', teamId: GUEST_EXPERIENCE, title: 'Heating technician', status: 'done', dueAt: '2026-11-28T12:00:00+01:00', overdue: false, shared: false },
        { id: 'J-gone', teamId: PM_BERLIN, title: 'Heating technician', status: 'cancelled', dueAt: '2026-11-28T11:00:00+01:00', overdue: false, shared: false },
      ],
      progress: caseProgress(c, jobs),
      group: null,
    })
  })

  it('uses the title the guest gave when there is one', () => {
    expect(trackCases(input([aCase({ id: 'C-1', guest_title: 'Heating' })]))[0]?.title).toBe('Heating')
  })

  it('a case without a reservation, an unverified contact, still shows', () => {
    const [c] = trackCases(input([aCase({ id: 'C-1', reservation_resource_id: null })]))
    expect({ guest: c?.guestName, unit: c?.unitName, building: c?.buildingId }).toEqual({ guest: null, unit: null, building: null })
  })

  it('orders Needs you first, then the agent, a team, the guest, resolved today; most urgent and earliest due first; newest resolved first', () => {
    const cases = [
      aCase({ id: 'C-resolved-early', status: 'resolved', resolved_at: '2026-11-28T09:00:00+01:00' }),
      aCase({ id: 'C-resolved-late', status: 'resolved', resolved_at: '2026-11-28T15:00:00+01:00' }),
      aCase({ id: 'C-guest', status: 'waiting_on_guest' }),
      aCase({ id: 'C-agent-low', urgency: 'low' }),
      aCase({ id: 'C-agent-high-later', urgency: 'high', created_at: '2026-11-28T17:30:00+01:00' }),
      aCase({ id: 'C-agent-high', urgency: 'high' }),
      aCase({ id: 'C-needs', status: 'needs_you' }),
      aCase({ id: 'C-old', status: 'resolved', resolved_at: '2026-11-20T09:00:00+01:00' }),
    ]
    expect(trackCases(input(cases)).map((c) => c.id)).toEqual([
      'C-needs',
      'C-agent-high',
      'C-agent-high-later',
      'C-agent-low',
      'C-guest',
      'C-resolved-late',
      'C-resolved-early',
      'C-old',
    ])
  })

  it('counts open cases for the sidebar', () => {
    expect(openCaseCount([aCase({ id: 'a' }), aCase({ id: 'b', status: 'needs_you' }), aCase({ id: 'c', status: 'resolved' })])).toBe(2)
  })
})

describe('cases that share a job go together, under their building', () => {
  // S01: Anna's repair, Camille's case, and one building check serving both.
  const anna = aCase({ id: 'C-2040', reservation_resource_id: ANNA })
  const camille = aCase({ id: 'C-2041', reservation_resource_id: CAMILLE })
  const daniel = aCase({ id: 'C-2042', reservation_resource_id: DANIEL })
  const repair = aJob({ id: 'J-1', unit_resource_id: 'unt-a80ad179fd0b' })
  const check = aJob({ id: 'J-2', scope: 'multi_unit', unit_resource_id: null, property_resource_id: LINDENHOF_BACK, title: 'Check the heating for the whole building' })
  const s01 = input([anna, camille, daniel], [repair, check], [link('C-2040', 'J-1'), link('C-2040', 'J-2'), link('C-2041', 'J-2')])

  it('Anna and Camille share the building check, in Lindenhof; Daniel is on his own', () => {
    const group = { id: 'group:C-2040', buildingId: LINDENHOF_BACK, caseIds: ['C-2040', 'C-2041'], jobIds: ['J-2'] }
    expect(trackCases(s01).map((c) => [c.id, c.group, c.tickets.map((t) => [t.id, t.shared])])).toEqual([
      ['C-2040', group, [['J-1', false], ['J-2', true]]],
      ['C-2041', group, [['J-2', true]]],
      ['C-2042', null, []],
    ])
  })

  it('a chain of shared jobs makes one group', () => {
    const third = aJob({ id: 'J-3' })
    const tracked = trackCases(input([anna, camille, daniel], [check, third], [link('C-2040', 'J-2'), link('C-2041', 'J-2'), link('C-2041', 'J-3'), link('C-2042', 'J-3')]))
    expect(tracked.map((c) => c.group?.caseIds)).toEqual([
      ['C-2040', 'C-2041', 'C-2042'],
      ['C-2040', 'C-2041', 'C-2042'],
      ['C-2040', 'C-2041', 'C-2042'],
    ])
  })

  it('without a multi-unit job the group is in the building of its first case', () => {
    const shared = aJob({ id: 'J-9', scope: 'unit' })
    const [first] = trackCases(input([daniel, anna], [shared], [link('C-2042', 'J-9'), link('C-2040', 'J-9')]))
    expect(first?.group?.buildingId).toBe(LINDENHOF_BACK)
  })

  it('a job linked to a case that is not loaded does not make a group', () => {
    expect(trackCases(input([anna], [check], [link('C-2040', 'J-2'), link('C-9999', 'J-2')]))[0]?.group).toBeNull()
  })

  it('in a column, the group stays together where its first case is', () => {
    const items = withGroups(trackCases(s01))
    expect(items.map((i) => (i.kind === 'group' ? i.cases.map((c) => c.id) : i.case.id))).toEqual([['C-2040', 'C-2041'], 'C-2042'])
  })

  it('on the board, each column shows the part of the group in that stage', () => {
    const resolved = { ...anna, status: 'resolved' as const, resolved_at: '2026-11-28T17:50:00+01:00' }
    const columns = boardColumns(trackCases(input([resolved, camille, daniel], [repair, check], s01.caseJobs.slice())))
    expect(columns.map((c) => [c.stage, c.count, c.items.map((i) => (i.kind === 'group' ? `${i.group.id}:${i.cases.map((k) => k.id)}` : i.case.id))])).toEqual([
      ['agent', 2, ['group:C-2040:C-2041', 'C-2042']],
      ['needs_you', 0, []],
      ['team', 0, []],
      ['guest', 0, []],
      ['resolved_today', 1, ['group:C-2040:C-2040']],
    ])
  })
})

describe('filters and search', () => {
  const cases = [
    aCase({ id: 'C-1', reservation_resource_id: ANNA, urgency: 'urgent', taken_over_by_id: AYLIN }),
    aCase({ id: 'C-2', reservation_resource_id: CAMILLE, urgency: 'high' }),
    aCase({ id: 'C-3', reservation_resource_id: DANIEL, status: 'resolved', resolved_at: '2026-11-28T09:00:00+01:00' }),
    aCase({ id: 'C-4', reservation_resource_id: DANIEL, status: 'resolved', resolved_at: '2026-11-25T09:00:00+01:00' }),
  ]
  const jobs = [aJob({ id: 'J-1', handed_to_id: GUEST_EXPERIENCE })]
  const list = trackCases(input(cases, jobs, [link('C-2', 'J-1')]))
  const ids = (f: Partial<typeof ALL_CURRENT>) => filterCases(list, { ...ALL_CURRENT, ...f }).map((c) => c.id)

  it.each([
    ['current: everything except cases resolved before today', {}, ['C-1', 'C-2', 'C-3']],
    ['all: older resolved cases too', { stage: 'all' as const }, ['C-1', 'C-2', 'C-3', 'C-4']],
    ['resolved earlier only', { stage: 'resolved' as const }, ['C-4']],
    ['one stage', { stage: 'resolved_today' as const }, ['C-3']],
    ['a team with a job on the case', { teamId: GUEST_EXPERIENCE }, ['C-2']],
    ['a building', { buildingId: LINDENHOF_BACK }, ['C-1', 'C-2']],
    ['an apartment', { unitId: 'unt-f781c5368a2e' }, ['C-2']],
    ['urgency', { urgency: 'urgent' as const }, ['C-1']],
    ['the agent owns the conversation', { owner: 'agent' }, ['C-2', 'C-3']],
    ['a colleague owns the conversation', { owner: AYLIN }, ['C-1']],
    ['search by guest name, without the accent', { query: 'zielinska' }, ['C-1']],
    ['search by part of the booking code, any case', { query: 'hmw3m' }, ['C-2']],
    ['search by case id', { query: 'c-3' }, ['C-3']],
    ['filters add up', { buildingId: LINDENHOF_BACK, urgency: 'high' as const }, ['C-2']],
  ])('%s', (_, f, expected) => {
    expect(ids(f)).toEqual(expected)
  })

  it('offers only the teams, buildings, apartments and colleagues some case has', () => {
    expect(filterChoices(list)).toEqual({
      teamIds: [GUEST_EXPERIENCE],
      buildingIds: [LINDENHOF_BACK, LINDENHOF_FRONT],
      units: [
        { id: 'unt-f781c5368a2e', name: 'Lindenhof Garden Flat 02' },
        { id: 'unt-a80ad179fd0b', name: 'Lindenhof Loft 31' },
        { id: 'unt-04d1cfc2733a', name: 'Lindenhof Studio 11' },
      ],
      colleagueIds: [AYLIN],
    })
  })
})
