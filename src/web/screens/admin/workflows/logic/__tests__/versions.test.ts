import { describe, expect, it } from 'vitest'
import { emptyWorkflow, toVersionColumns, type Workflow } from '../../../../../../domain/workflows'
import { actsSummary, currentWorkflow, nameFrom, runStats, versionLabel, versionsOf, type VersionRow } from '../versions'

const W = 'w1'
const row = (number: number, status: VersionRow['status'], workflow: Workflow = emptyWorkflow()): VersionRow =>
  ({
    id: `v${number}`,
    workflow_id: W,
    number,
    status,
    source: status === 'waiting_for_approval' ? 'drafted_by_agent' : 'written',
    ...toVersionColumns(workflow),
    note: null,
    drafted_from_case_id: null,
    created_by_id: null,
    published_by_id: null,
    published_at: null,
    created_at: '2026-11-28T10:00:00Z',
    updated_at: '2026-11-28T10:00:00Z',
  }) as VersionRow

const picked = (live: string | null, rows: VersionRow[]) => {
  const v = versionsOf({ id: W, live_version_id: live }, rows)
  return { live: v.live?.number ?? null, making: v.making?.number ?? null, shown: v.shown?.number ?? null, label: versionLabel(v).label }
}

describe('which version the canvas shows', () => {
  it.each([
    ['a draft over the live version', 'v1', [row(1, 'published'), row(2, 'draft')], { live: 1, making: 2, shown: 2, label: 'Draft v2 · live v1' }],
    ['the live version when nothing is in the making', 'v1', [row(1, 'published'), row(2, 'published')], { live: 1, making: null, shown: 1, label: 'Live v1' }],
    ['the newest published one when none is live', null, [row(1, 'published'), row(2, 'published')], { live: null, making: null, shown: 2, label: 'Off' }],
    ['a new workflow’s first draft', null, [row(1, 'draft')], { live: null, making: 1, shown: 1, label: 'Draft v1 · not live yet' }],
    [
      'the agent’s draft, waiting',
      'v1',
      [row(1, 'published'), row(2, 'waiting_for_approval')],
      { live: 1, making: 2, shown: 2, label: 'Drafted by the agent · v2 waiting for approval' },
    ],
  ])('%s', (_, live, rows, expected) => {
    expect(picked(live, rows)).toEqual(expected)
  })
})

describe('an edit on its way to the server', () => {
  const stored = { workflow: emptyWorkflow({ topic: 'stored' }), updated_at: '2026-11-28T10:00:00.123456+00:00' }
  const mine = emptyWorkflow({ topic: 'mine' })

  it.each([
    ['still being saved: the canvas shows the edit', { workflow: mine, savedAt: null }, 'mine'],
    ['saved, the live row not caught up yet: the edit', { workflow: mine, savedAt: '2026-11-28T10:00:01.000Z' }, 'mine'],
    ['saved and caught up: the stored row', { workflow: mine, savedAt: '2026-11-28T10:00:00.123Z' }, 'stored'],
    ['none: the stored row', null, 'stored'],
  ])('%s', (_, unsaved, topic) => {
    expect(currentWorkflow(stored, unsaved)?.trigger.topic).toBe(topic)
  })
})

describe('the workflow list', () => {
  const now = new Date('2026-11-28T12:00:00Z')
  it('counts runs of the last 7 days and the share handed to a person', () => {
    expect(
      runStats(
        [
          { started_at: '2026-11-28T11:00:00Z', status: 'resolved' },
          { started_at: '2026-11-25T11:00:00Z', status: 'handed_to_person' },
          { started_at: '2026-11-22T11:00:00Z', status: 'running' },
          { started_at: '2026-11-20T11:00:00Z', status: 'handed_to_person' }, // older than 7 days
        ],
        now,
      ),
    ).toEqual({ runs: 3, toPersonPercent: 33 })
  })

  it('has no share without runs', () => {
    expect(runStats([], now)).toEqual({ runs: 0, toPersonPercent: null })
  })

  it.each([
    ['no acting step', [], 'nothing acts'],
    ['every acting step runs', [{ id: 'u', type: 'unlock_door', acts: undefined }], 'all run'],
    [
      'some ask first',
      [
        { id: 'u', type: 'unlock_door', acts: 'asks_at_night' },
        { id: 'j', type: 'open_job', acts: undefined },
        { id: 't', type: 'tell_guest', acts: undefined },
      ],
      '1 runs, asks at night · 1 runs',
    ],
  ])('sums up what acts on its own: %s', (_, steps, expected) => {
    const workflow = { ...emptyWorkflow(), steps: steps.map((s) => ({ ...s, title: s.id, fields: {}, next: {} })) } as Workflow
    expect(actsSummary(workflow)).toBe(expected)
  })

  it.each([
    ['When a guest stays longer, remove the cleaning. Then tell the partner.', 'When a guest stays longer, remove the cleaning'],
    ['  wifi is down  ', 'Wifi is down'],
    ['x'.repeat(80), `X${'x'.repeat(58)}…`],
    ['   ', 'New workflow'],
  ])('names a described workflow after its first sentence: %s', (description, name) => {
    expect(nameFrom(description)).toBe(name)
  })
})
