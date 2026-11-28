import { describe, expect, it } from 'vitest'
import type { Tables } from '../../../../../domain/db.types'
import {
  allowedFor,
  decisionOptionsOf,
  decisionsFor,
  fieldRoute,
  nextLabel,
  nextStage,
  reportEffect,
  rowVersion,
  stageTimes,
  stillWaiting,
  teamBoard,
  type ChangeKind,
  type Me,
} from '../jobs'
import { aJob, at, JONAS, KOWALCZYK, OTHER_TEAM, SOPHIE, TEAM } from './rows'

const ME: Me = { personId: SOPHIE, teamId: TEAM }
const ids = (rows: { id: string }[]) => rows.map((r) => r.id)

describe('the field route', () => {
  it('holds only my open jobs, overdue first, then the earliest due', () => {
    const jobs = [
      aJob({ id: 'J-1', held_by_id: SOPHIE, due_at: at('21:00') }),
      aJob({ id: 'J-2', held_by_id: SOPHIE, due_at: at('17:00') }), // overdue
      aJob({ id: 'J-3', held_by_id: SOPHIE, due_at: at('19:00') }),
      aJob({ id: 'J-4', held_by_id: JONAS, due_at: at('16:00') }), // a colleague's
      aJob({ id: 'J-5', held_by_id: null, due_at: at('16:00') }), // nobody's
      aJob({ id: 'J-6', held_by_id: SOPHIE, due_at: at('12:00'), status: 'done', stage: 'done', updated_at: at('15:00') }),
      aJob({ id: 'J-7', held_by_id: SOPHIE, due_at: at('16:30') }), // overdue, longer
    ]
    const route = fieldRoute(jobs, SOPHIE)
    expect({ open: ids(route.open), done: ids(route.done) }).toEqual({ open: ['J-7', 'J-2', 'J-3', 'J-1'], done: ['J-6'] })
  })

  it('lists the latest finished job first', () => {
    const jobs = [
      aJob({ id: 'J-1', held_by_id: SOPHIE, status: 'done', stage: 'done', updated_at: at('11:00') }),
      aJob({ id: 'J-2', held_by_id: SOPHIE, status: 'done', stage: 'done', updated_at: at('15:00') }),
    ]
    expect(ids(fieldRoute(jobs, SOPHIE).done)).toEqual(['J-2', 'J-1'])
  })
})

describe('the team board', () => {
  const colleagues = [
    { id: JONAS, name: 'Jonas Albrecht' },
    { id: SOPHIE, name: 'Sophie Wendt' },
  ]

  it('shows what nobody has taken, who has what with me first, and what is with partners', () => {
    const jobs = [
      aJob({ id: 'J-1', held_by_id: null, due_at: at('21:00') }),
      aJob({ id: 'J-2', held_by_id: null, due_at: at('17:00') }),
      aJob({ id: 'J-3', held_by_id: SOPHIE }),
      aJob({ id: 'J-4', held_by_id: JONAS, dispatched_to_id: KOWALCZYK, booked_for: at('16:00') }),
      aJob({ id: 'J-5', held_by_id: null, status: 'done' }), // done: off the board
      aJob({ id: 'J-6', held_by_id: null, handed_to_id: OTHER_TEAM }), // another team's
    ]
    const board = teamBoard(jobs, { teamId: TEAM, me: SOPHIE, colleagues })
    expect({
      notTaken: ids(board.notTaken),
      holders: board.holders.map((h) => [h.personId, ids(h.jobs)]),
      partners: board.partners.map((p) => [p.partnerId, ids(p.jobs)]),
    }).toEqual({
      notTaken: ['J-2', 'J-1'],
      holders: [
        [SOPHIE, ['J-3']],
        [JONAS, ['J-4']],
      ],
      partners: [[KOWALCZYK, ['J-4']]],
    })
  })
})

describe('decisions', () => {
  it('are the team’s jobs waiting for a choice or the owner’s consent, most urgent first', () => {
    const options = [{ id: 'today', label: 'Book today 16:00', needsOwnerConsent: false }]
    const jobs = [
      aJob({ id: 'J-1', urgency: 'medium', status: 'waiting', waiting_for: 'decision', decision_options: options }),
      aJob({ id: 'J-2', urgency: 'urgent', status: 'waiting', waiting_for: 'owner_consent', owner_consent: 'asked' }),
      aJob({ id: 'J-3', urgency: 'urgent', status: 'waiting', waiting_for: 'parts' }), // not a decision
      aJob({ id: 'J-4', urgency: 'high', status: 'waiting', waiting_for: 'decision', handed_to_id: OTHER_TEAM }), // another team's
      aJob({ id: 'J-5', urgency: 'medium', due_at: at('12:00'), status: 'waiting', waiting_for: 'decision', decision_options: options }),
    ]
    expect(ids(decisionsFor(jobs, TEAM))).toEqual(['J-2', 'J-5', 'J-1'])
  })

  it('reads the agent’s options, and none when they do not parse', () => {
    const stored = [{ id: 'today', label: 'Book today 16:00', costEur: 180, when: '2026-11-28T16:00:00+01:00', needsOwnerConsent: false }]
    expect([
      decisionOptionsOf({ decision_options: stored }),
      decisionOptionsOf({ decision_options: null }),
      decisionOptionsOf({ decision_options: [{ label: 'no id' }] }),
    ]).toEqual([stored, null, null])
  })
})

describe('the buttons on a job', () => {
  it.each<[string, Parameters<typeof aJob>[0], ChangeKind[]]>([
    ['a job nobody holds can be taken by the team', { held_by_id: null }, ['take', 'handTo', 'dispatch', 'check']],
    ['the holder moves the visit on, reports and shares it', { held_by_id: SOPHIE, stage: 'accepted' }, ['handOver', 'handTo', 'askToJoin', 'dispatch', 'plan', 'stage', 'wait', 'report', 'check']],
    ['a colleague’s job is theirs to move on', { held_by_id: JONAS }, ['check']],
    ['a done job has no buttons', { held_by_id: SOPHIE, status: 'done', stage: 'done' }, []],
  ])('%s', (_, fields, expected) => {
    expect([...allowedFor(aJob(fields), ME)]).toEqual(expected)
  })
})

describe('the next tap on the job tracker', () => {
  const holderMay = new Set<ChangeKind>(['stage', 'report'])

  it.each([
    [null, 'accepted'],
    ['accepted', 'en_route'],
    ['en_route', 'on_site'],
    ['on_site', 'in_progress'],
    ['in_progress', 'done'],
  ] as const)('after %s comes %s', (stage, next) => {
    expect(nextStage(aJob({ held_by_id: SOPHIE, stage }), holderMay)?.stage).toBe(next)
  })

  it.each([
    ['the visit is done', aJob({ held_by_id: SOPHIE, stage: 'done', status: 'done' }), holderMay],
    ['the sender may not move the stage', aJob({ held_by_id: JONAS, stage: 'accepted' }), new Set<ChangeKind>(['check'])],
    ['a dispatched job is done once checked, not by a tap', aJob({ held_by_id: SOPHIE, stage: 'in_progress', dispatched_to_id: KOWALCZYK }), holderMay],
  ])('there is none when %s', (_, job, allowed) => {
    expect(nextStage(job, allowed)).toBeNull()
  })

  it('says what is next on the field route', () => {
    const waiting = aJob({ status: 'waiting', waiting_for: 'owner_consent', owner_consent: 'asked' })
    const withPartner = aJob({ held_by_id: SOPHIE, stage: 'accepted', status: 'in_progress', dispatched_to_id: KOWALCZYK })
    const reported = { ...withPartner, outcome: 'needs_technician' as const, reported_at: at('17:00') }
    const allowed = new Set<ChangeKind>(['stage', 'check'])
    expect([
      nextLabel(aJob({ held_by_id: SOPHIE }), allowed),
      nextLabel(waiting, new Set()),
      nextLabel(withPartner, allowed),
      nextLabel(reported, allowed),
    ]).toEqual(['Accept job', 'Waiting for the owner’s consent', 'With the partner', 'Check the work'])
  })
})

type EventRow = Pick<Tables<'events'>, 'kind' | 'occurred_at' | 'visibility' | 'data'>
const ev = (occurredAt: string, kind: string, change: Record<string, string>, visibility: 'internal' | 'guest' = 'internal'): EventRow => ({
  kind,
  occurred_at: occurredAt,
  visibility,
  data: { change },
})

describe('when each step happened', () => {
  it('reads the times from the job’s timeline', () => {
    const events = [
      ev(at('18:40'), 'job_taken', { kind: 'take' }),
      ev(at('19:05'), 'job_stage_changed', { kind: 'stage', stage: 'en_route' }),
      ev(at('19:20'), 'job_stage_changed', { kind: 'stage', stage: 'on_site' }),
      ev(at('19:20'), 'job_stage_changed', {}, 'guest'), // the guest's line: no time of its own
      ev(at('19:50'), 'job_done', { kind: 'report', outcome: 'fixed_on_site' }),
    ]
    expect(stageTimes(events)).toEqual({ accepted: at('18:40'), en_route: at('19:05'), on_site: at('19:20'), done: at('19:50') })
  })

  it('takes the latest time when a step happened twice, and a report that leaves the job open is no step', () => {
    const events = [
      ev(at('19:30'), 'job_stage_changed', { kind: 'stage', stage: 'on_site' }),
      ev(at('19:10'), 'job_stage_changed', { kind: 'stage', stage: 'on_site' }),
      ev(at('19:40'), 'job_reported', { kind: 'report', outcome: 'needs_technician' }),
    ]
    expect(stageTimes(events)).toEqual({ on_site: at('19:30') })
  })
  it('starts over after a hand-off, so the next holder does not inherit the times', () => {
    const events = [
      ev(at('18:40'), 'job_taken', { kind: 'take' }),
      ev(at('19:05'), 'job_stage_changed', { kind: 'stage', stage: 'en_route' }),
      ev(at('19:10'), 'job_handed_over', { kind: 'handOver', toPersonId: JONAS }),
      ev(at('19:30'), 'job_stage_changed', { kind: 'stage', stage: 'accepted' }),
    ]
    const handedTo = [
      ev(at('18:40'), 'job_taken', { kind: 'take' }),
      ev(at('19:05'), 'job_stage_changed', { kind: 'stage', stage: 'on_site' }),
      ev(at('19:10'), 'job_handed_to', { kind: 'handTo', teamId: OTHER_TEAM }),
    ]
    expect([stageTimes(events), stageTimes(handedTo)]).toEqual([{ accepted: at('19:30') }, {}])
  })
})

describe('what a report does', () => {
  it.each([
    ['fixed on site closes my own job', 'fixed_on_site', null, 'closes'],
    ['fixed on site leaves a dispatched job open until it is checked', 'fixed_on_site', KOWALCZYK, 'stays_open'],
    ['needs owner OK waits for the owner', 'needs_owner_ok', null, 'waits_for_owner'],
    ['needs technician stays open', 'needs_technician', null, 'stays_open'],
    ['needs a move stays open', 'needs_move', null, 'stays_open'],
  ] as const)('%s', (_, outcome, dispatched, effect) => {
    expect(reportEffect(outcome, { dispatched_to_id: dispatched })).toBe(effect)
  })
})

describe('waiting for a change to show up', () => {
  const job = aJob({ id: 'J-1', updated_at: at('19:00') })
  const sent = { jobId: 'J-1', version: rowVersion(job, []) }

  it('waits while the job’s live row has not moved on', () => {
    expect(stillWaiting(sent, () => rowVersion(job, []))).toBe(true)
  })

  it.each([
    ['the job was updated', () => rowVersion({ ...job, updated_at: at('19:01') }, [])],
    ['a colleague was asked to join', () => rowVersion(job, [{ job_id: 'J-1' }])],
  ])('stops waiting when %s', (_, current) => {
    expect(stillWaiting(sent, current)).toBe(false)
  })

  it('does not wait when nothing was sent, or the job was not loaded', () => {
    expect([stillWaiting(null, () => 'v'), stillWaiting({ jobId: 'J-9', version: undefined }, () => undefined)]).toEqual([false, false])
  })
})
