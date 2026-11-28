import { afterAll, expect, it } from 'vitest'
import { fromVersionColumns, type VersionColumns, type Workflow } from '../../../domain/workflows/index.ts'
import { ANNA, AYLIN, DANIEL, query } from '../../casework/__tests__/fixtures.ts'
import { createPg, type Pg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { tryWorkflow } from '../index.ts'

// Try it: a workflow played against a scenario with the scripted agent and
// simulated locks, in a sandbox that is rolled back. Against the local database.

const pg = createPg()
afterAll(() => pg.end())

async function seeded(versionId: string): Promise<Workflow> {
  const [row] = await query<VersionColumns>(pg, `select trigger, graph, level, time_budget_seconds, limits from workflow_versions where id = $1`, [versionId])
  const read = fromVersionColumns(row)
  if (!read.ok) throw new Error(read.issues.join('; '))
  return read.value
}
const LOCKOUT_V1 = '8a0c1f3e-5b1d-4c2a-9f00-000000000101'
const HEATING_V1 = '8a0c1f3e-5b1d-4c2a-9f00-000000000102'
const counts = (db: Pg) =>
  query<{ cases: number; runs: number; workflows: number; notifications: number }>(
    db,
    `select (select count(*)::int from cases) as cases, (select count(*)::int from workflow_runs) as runs,
            (select count(*)::int from workflows) as workflows, (select count(*)::int from notifications) as notifications`,
  )
const steps = (result: { path: { stepId: string; label: string }[] }) => result.path.map((s) => `${s.stepId}:${s.label}`)

it('S02 with the seeded lockout workflow: the dead lock leads to the key box, and nothing is kept', async () => {
  const before = await counts(pg)
  const result = await tryWorkflow({ pg }, { scenario: 'S02', workflow: await seeded(LOCKOUT_V1) })
  expect({ followed: result.followed, status: result.status, path: steps(result), issues: result.issues }).toEqual({
    followed: true,
    status: 'resolved',
    path: ['unlock:failed', 'key_box:worked', 'guest_inside:worked', 'resolve:worked'],
    issues: [],
  })
  expect(result.guestSaw.some((t) => t.includes('2580'))).toBe(true)
  expect(await counts(pg)).toEqual(before)
})

it('S02 when the lock answers: the door opens and the key box is skipped', async () => {
  const result = await tryWorkflow({ pg }, { scenario: 'S02_lock_answers', workflow: await seeded(LOCKOUT_V1) })
  expect(steps(result)).toEqual(['unlock:worked', 'guest_inside:worked', 'resolve:worked'])
})

it('a draft that changes a step takes another path', async () => {
  const v1 = await seeded(LOCKOUT_V1)
  const draft: Workflow = { ...v1, steps: v1.steps.map((s) => (s.id === 'key_box' ? { ...s, next: { ...s.next, worked: 'hand_over' } } : s)) }
  const result = await tryWorkflow({ pg }, { scenario: 'S02', workflow: draft })
  expect({ status: result.status, path: steps(result) }).toEqual({ status: 'handed_to_person', path: ['unlock:failed', 'key_box:worked', 'hand_over:worked'] })
})

it('S01 with the seeded heating workflow: the repair job, the check, the guest asked, resolved', async () => {
  const result = await tryWorkflow({ pg }, { scenario: 'S01', workflow: await seeded(HEATING_V1) })
  expect({ status: result.status, path: steps(result) }).toEqual({
    status: 'resolved',
    path: ['tried_reset:yes', 'repair_job:worked', 'repair_checked:worked', 'ask_warm:answered', 'fixed:yes', 'resolve:worked'],
  })
  expect(result.guestSaw).toContain('The repair is done. Is everything working again?')
})

it('a workflow whose trigger does not fit the scenario is not followed', async () => {
  const v1 = await seeded(LOCKOUT_V1)
  const result = await tryWorkflow({ pg }, { scenario: 'S01', workflow: v1 })
  expect({ followed: result.followed, path: result.path }).toEqual({ followed: false, path: [] })
})

it('plays the scenario also while a real case of its guest waits in Needs you or a colleague holds it', () =>
  rolledBack(pg, async (db) => {
    await query(
      db,
      `insert into cases (id, reservation_resource_id, title, urgency, status, needs_you_reason, handover_note) values
       ('C-990001', $1, 'Wants a person', 'medium', 'needs_you', 'guest_asked', 'The guest asked for a person'),
       ('C-990002', $2, 'Noise', 'low', 'in_progress', null, null)`,
      [DANIEL, ANNA],
    )
    await query(db, `update cases set taken_over_by_id = $1, taken_over_at = now() where id = 'C-990002'`, [AYLIN])
    const daniel = await tryWorkflow({ pg: db }, { scenario: 'S02_lock_answers', workflow: await seeded(LOCKOUT_V1) })
    expect(steps(daniel)).toEqual(['unlock:worked', 'guest_inside:worked', 'resolve:worked'])
    const anna = await tryWorkflow({ pg: db }, { scenario: 'S01', workflow: await seeded(HEATING_V1) })
    expect(anna.status).toBe('resolved')
    // The real cases are as they were.
    expect(await query(db, `select id, status::text, needs_you_reason, taken_over_by_id from cases where id in ('C-990001', 'C-990002') order by id`)).toEqual([
      { id: 'C-990001', status: 'needs_you', needs_you_reason: 'guest_asked', taken_over_by_id: null },
      { id: 'C-990002', status: 'in_progress', needs_you_reason: null, taken_over_by_id: AYLIN },
    ])
  }))
