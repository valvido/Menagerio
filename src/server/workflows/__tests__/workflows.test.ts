import { afterAll, describe, expect, it } from 'vitest'
import { validate, type Edit } from '../../../domain/workflows/index.ts'
import { AYLIN, GUEST_COMM, GUEST_EXPERIENCE, PRIYA, query } from '../../casework/__tests__/fixtures.ts'
import { createPg, type Pg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createWorkflows, editableOf, type Editor, type WorkflowView, type Workflows } from '../index.ts'

// Workflow versions against the local database (npm run db:reset), each test
// rolled back. The seed has "Guest can't get in" (S02) with v1 published and live.

const root = createPg()
afterAll(() => root.end())

const LOCKOUT = '8a0c1f3e-5b1d-4c2a-9f00-000000000001'
const LOCKOUT_V1 = '8a0c1f3e-5b1d-4c2a-9f00-000000000101'
const aylin: Editor = { personId: AYLIN, teamId: GUEST_COMM }
const priya: Editor = { personId: PRIYA, teamId: GUEST_EXPERIENCE }

const scenario = (fn: (workflows: Workflows, pg: Pg) => Promise<void>) => () => rolledBack(root, (pg) => fn(createWorkflows({ pg }), pg))

/** Each version as number and status, newest first, and which one is live. */
const versionsOf = (w: WorkflowView | null) =>
  w && { live: w.versions.find((v) => v.id === w.liveVersionId)?.number ?? null, versions: w.versions.map((v) => `v${v.number} ${v.status}`) }

const TIGHTER: Edit = { op: 'setLimits', limits: { unlocksPerStay: 1 } }

/** A complete small workflow: tell the guest, then resolve. */
const COMPLETE: Edit[] = [
  { op: 'setTrigger', trigger: { topic: 'wifi', condition: 'The guest asks for the wifi password.' } },
  { op: 'addStep', type: 'tell_guest', id: 'tell', fields: { message: 'The password is on the router.' } },
  { op: 'addStep', type: 'resolve_case', id: 'done', after: { stepId: 'tell', outcome: 'worked' } },
]

/** Adds a version the agent drafted, waiting for approval, as the agent's runtime will. */
async function agentDraft(pg: Pg, workflowId: string, number: number, complete = true) {
  const graph = complete
    ? { start: 'hand', steps: [{ id: 'hand', type: 'hand_to_person', title: 'Hand to a person', fields: { reason: 'agent_unsure' }, next: {} }] }
    : { start: null, steps: [] }
  await query(
    pg,
    `insert into workflow_versions (workflow_id, number, status, source, trigger, graph)
     values ($1, $2, 'waiting_for_approval', 'drafted_by_agent', $3::jsonb, $4::jsonb)`,
    [workflowId, number, JSON.stringify({ event: 'guest.said', topic: 'smoke', condition: 'A smoke detector beeps.' }), JSON.stringify(graph)],
  )
}

describe('creating a workflow', () => {
  it(
    'starts with an empty draft v1 that is not live',
    scenario(async (workflows) => {
      const result = await workflows.create(aylin, { name: '  Wifi does not work ', trigger: { topic: 'wifi' } })
      if (!result.ok) throw new Error(result.reason)
      expect({
        name: result.workflow.name,
        ...versionsOf(result.workflow),
        workflow: editableOf(result.workflow),
      }).toEqual({
        name: 'Wifi does not work',
        live: null,
        versions: ['v1 draft'],
        workflow: expect.objectContaining({ start: null, steps: [], trigger: { event: 'guest.said', topic: 'wifi', condition: '' } }),
      })
    }),
  )

  it.each([
    ['an empty name', '   ', { ok: false, reason: 'invalid_name' }],
    ['a name over 120 characters', 'x'.repeat(121), { ok: false, reason: 'invalid_name' }],
  ])(
    '%s is refused',
    (_, name, expected) =>
      scenario(async (workflows) => {
        expect(await workflows.create(aylin, { name })).toEqual(expected)
      })(),
  )
})

describe('editing the draft', () => {
  it(
    'the first edit of a published workflow starts draft v2 from the live version, and leaves v1 as it was',
    scenario(async (workflows) => {
      const before = editableOf((await workflows.read(LOCKOUT))!)!
      const result = await workflows.edit(aylin, LOCKOUT, [TIGHTER])
      if (!result.ok) throw new Error(result.reason)
      const v1 = result.workflow.versions.find((v) => v.id === LOCKOUT_V1)!
      expect({ ...versionsOf(result.workflow), draft: result.version.workflow, v1: v1.workflow }).toEqual({
        live: 1,
        versions: ['v2 draft', 'v1 published'],
        draft: { ...before, limits: { ...before.limits, unlocksPerStay: 1 } },
        v1: before,
      })
    }),
  )

  it(
    'later edits change the same draft',
    scenario(async (workflows) => {
      await workflows.edit(aylin, LOCKOUT, [TIGHTER])
      const result = await workflows.edit(aylin, LOCKOUT, [{ op: 'setLevel', level: 'careful' }])
      if (!result.ok) throw new Error(result.reason)
      expect({ ...versionsOf(result.workflow), limit: result.version.workflow?.limits.unlocksPerStay, level: result.version.workflow?.level }).toEqual({
        live: 1,
        versions: ['v2 draft', 'v1 published'],
        limit: 1,
        level: 'careful',
      })
    }),
  )

  it(
    'an edit that would break the graph is refused as a whole, and nothing is saved',
    scenario(async (workflows) => {
      await workflows.edit(aylin, LOCKOUT, [TIGHTER])
      const result = await workflows.edit(aylin, LOCKOUT, [
        { op: 'setLevel', level: 'fast' },
        { op: 'connect', from: 'unlock', outcome: 'worked', to: 'unlock' },
      ])
      const draft = (await workflows.read(LOCKOUT))!.versions[0]
      expect({ result, level: draft.workflow?.level, updated: draft.status }).toEqual({
        result: { ok: false, reason: 'edit_refused', detail: expect.any(String) },
        level: 'balanced',
        updated: 'draft',
      })
    }),
  )

  it(
    'a refused first edit starts no draft',
    scenario(async (workflows) => {
      const result = await workflows.edit(aylin, LOCKOUT, [{ op: 'removeStep', stepId: 'no_such_step' }])
      expect({ result: result.ok, ...versionsOf(await workflows.read(LOCKOUT)) }).toEqual({ result: false, live: 1, versions: ['v1 published'] })
    }),
  )

  it(
    'editing a version the agent drafted makes it a draft the admin publishes',
    scenario(async (workflows, pg) => {
      await agentDraft(pg, LOCKOUT, 2)
      const result = await workflows.edit(aylin, LOCKOUT, [{ op: 'setStep', stepId: 'hand', title: 'Ask a colleague' }])
      if (!result.ok) throw new Error(result.reason)
      expect({ ...versionsOf(result.workflow), source: result.version.source }).toEqual({
        live: 1,
        versions: ['v2 draft', 'v1 published'],
        source: 'drafted_by_agent',
      })
    }),
  )
})

describe('publishing', () => {
  it(
    'a complete draft goes live, and records who published it',
    scenario(async (workflows) => {
      await workflows.edit(aylin, LOCKOUT, [TIGHTER])
      const result = await workflows.publish(aylin, LOCKOUT, 'One remote unlock per stay')
      if (!result.ok) throw new Error(result.reason)
      const v2 = result.workflow.versions[0]
      expect({ ...versionsOf(result.workflow), by: v2.publishedById, note: v2.note }).toEqual({
        live: 2,
        versions: ['v2 published', 'v1 published'],
        by: AYLIN,
        note: 'One remote unlock per stay',
      })
    }),
  )

  it(
    'an incomplete draft is refused with what is missing, and stays a draft',
    scenario(async (workflows) => {
      const created = await workflows.create(aylin, { name: 'Wifi' })
      if (!created.ok) throw new Error(created.reason)
      const id = created.workflow.id
      await workflows.edit(aylin, id, [COMPLETE[1]])
      const result = await workflows.publish(aylin, id)
      const after = (await workflows.read(id))!
      expect({ result, ...versionsOf(after) }).toEqual({
        // The trigger has no condition yet, and "Tell the guest" leads nowhere.
        result: { ok: false, reason: 'not_ready', issues: validate(editableOf(after)!) },
        live: null,
        versions: ['v1 draft'],
      })
      expect(validate(editableOf(after)!).map((i) => i.code)).toEqual(['condition_missing', 'outcome_not_connected'])
    }),
  )

  it(
    'a new workflow built through edits can be published',
    scenario(async (workflows) => {
      const created = await workflows.create(aylin, { name: 'Wifi' })
      if (!created.ok) throw new Error(created.reason)
      await workflows.edit(aylin, created.workflow.id, COMPLETE)
      expect(versionsOf(await workflows.publish(aylin, created.workflow.id).then((r) => (r.ok ? r.workflow : null)))).toEqual({
        live: 1,
        versions: ['v1 published'],
      })
    }),
  )

  it(
    'without a draft there is nothing to publish',
    scenario(async (workflows) => {
      expect(await workflows.publish(aylin, LOCKOUT)).toEqual({ ok: false, reason: 'no_draft' })
    }),
  )
})

describe('rolling back', () => {
  it(
    'makes an older published version live again, and keeps the newer one',
    scenario(async (workflows) => {
      await workflows.edit(aylin, LOCKOUT, [TIGHTER])
      await workflows.publish(aylin, LOCKOUT)
      const result = await workflows.rollBack(aylin, LOCKOUT, LOCKOUT_V1)
      expect(versionsOf(result.ok ? result.workflow : null)).toEqual({ live: 1, versions: ['v2 published', 'v1 published'] })
    }),
  )

  it(
    'a draft cannot be made live',
    scenario(async (workflows) => {
      const edited = await workflows.edit(aylin, LOCKOUT, [TIGHTER])
      if (!edited.ok) throw new Error(edited.reason)
      expect(await workflows.rollBack(aylin, LOCKOUT, edited.version.id)).toEqual({ ok: false, reason: 'not_published' })
    }),
  )

  it(
    'a version of another workflow is not found',
    scenario(async (workflows) => {
      expect(await workflows.rollBack(aylin, '8a0c1f3e-5b1d-4c2a-9f00-000000000002', LOCKOUT_V1)).toEqual({ ok: false, reason: 'not_found' })
    }),
  )
})

describe('a version the agent drafted', () => {
  it(
    'approved, it goes live',
    scenario(async (workflows, pg) => {
      await agentDraft(pg, LOCKOUT, 2)
      const result = await workflows.decide(aylin, LOCKOUT, 'approve')
      expect(versionsOf(result.ok ? result.workflow : null)).toEqual({ live: 2, versions: ['v2 published', 'v1 published'] })
    }),
  )

  it(
    'incomplete, it cannot be approved',
    scenario(async (workflows, pg) => {
      await agentDraft(pg, LOCKOUT, 2, false)
      const result = await workflows.decide(aylin, LOCKOUT, 'approve')
      expect({ reason: result.ok ? null : result.reason, ...versionsOf(await workflows.read(LOCKOUT)) }).toEqual({
        reason: 'not_ready',
        live: 1,
        versions: ['v2 waiting_for_approval', 'v1 published'],
      })
    }),
  )

  it(
    'rejected, it is discarded and the live version stays',
    scenario(async (workflows, pg) => {
      await agentDraft(pg, LOCKOUT, 2)
      const result = await workflows.decide(aylin, LOCKOUT, 'reject')
      expect(versionsOf(result.ok ? result.workflow : null)).toEqual({ live: 1, versions: ['v1 published'] })
    }),
  )

  it(
    'rejected as the only version, the whole workflow goes',
    scenario(async (workflows, pg) => {
      const [row] = await query<{ id: string }>(pg, `insert into workflows (name) values ('Smoke detector beeping') returning id::text`)
      await agentDraft(pg, row.id, 1)
      const result = await workflows.decide(aylin, row.id, 'reject')
      expect({ result, after: await workflows.read(row.id) }).toEqual({ result: { ok: true, workflow: null }, after: null })
    }),
  )

  it(
    'a second decision finds nothing waiting',
    scenario(async (workflows, pg) => {
      await agentDraft(pg, LOCKOUT, 2)
      await workflows.decide(aylin, LOCKOUT, 'approve')
      expect(await workflows.decide(aylin, LOCKOUT, 'reject')).toEqual({ ok: false, reason: 'not_waiting' })
    }),
  )
})

describe('who may change workflows', () => {
  it.each([
    ['create', (w: Workflows) => w.create(priya, { name: 'Mine' })],
    ['rename', (w: Workflows) => w.rename(priya, LOCKOUT, 'Mine')],
    ['edit', (w: Workflows) => w.edit(priya, LOCKOUT, [TIGHTER])],
    ['publish', (w: Workflows) => w.publish(priya, LOCKOUT)],
    ['roll back', (w: Workflows) => w.rollBack(priya, LOCKOUT, LOCKOUT_V1)],
    ['approve', (w: Workflows) => w.decide(priya, LOCKOUT, 'approve')],
  ])(
    'Guest Experience cannot %s',
    (_, act) =>
      scenario(async (workflows) => {
        expect({ result: await act(workflows), ...versionsOf(await workflows.read(LOCKOUT)) }).toEqual({
          result: { ok: false, reason: 'forbidden' },
          live: 1,
          versions: ['v1 published'],
        })
      })(),
  )

  it(
    'an id that is not a workflow is not found',
    scenario(async (workflows) => {
      expect(await workflows.edit(aylin, 'not-a-workflow', [TIGHTER])).toEqual({ ok: false, reason: 'not_found' })
    }),
  )
})
