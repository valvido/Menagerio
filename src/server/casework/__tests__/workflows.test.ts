import { afterAll, describe, expect, it } from 'vitest'
import { fromVersionColumns, toVersionColumns, validate, type Step, type VersionColumns, type Workflow } from '../../../domain/workflows/index.ts'
import { scriptedModel } from '../../agent/index.ts'
import { fixedClock } from '../../clock/index.ts'
import { doorTools } from '../../doors/index.ts'
import { memoryLockStore, simulatedLocks, type LockRecord, type SimulatedLocks } from '../../locks/index.ts'
import { createPg, type Pg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createCasework, type Casework } from '../index.ts'
import { admin, ANNA, AYLIN, DANIEL, event, management, openDrafts, query, said, SOPHIE } from './fixtures.ts'

// Workflows in casework: a case picks the live workflow whose trigger applies,
// runs its steps (code steps in code, judgement steps with the model at the
// step's level), keeps the version it started with, and a case no workflow
// fit drafts one when it is resolved. With the scripted agent and simulated
// locks, against the local database (rolled back).

const root = createPg()
afterAll(() => root.end())

const LOCKOUT = '8a0c1f3e-5b1d-4c2a-9f00-000000000001'
const LOCKOUT_V1 = '8a0c1f3e-5b1d-4c2a-9f00-000000000101'
const APARTMENT_LOCK = 'sml-a8eb8ee4c426'
const LOCKS: LockRecord[] = [
  { lockId: APARTMENT_LOCK, name: 'Lindenhof 11', kind: 'smart_lock', online: true, battery: 9, lastSeenAt: null },
  { lockId: 'sml-66f47d830895', name: 'Lindenhof gate', kind: 'pinpad', online: true, battery: null, lastSeenAt: null },
  { lockId: 'sml-32265bcdf9fd', name: 'Lindenhof front building door', kind: 'pinpad', online: true, battery: null, lastSeenAt: null },
]
const at = (time: string, day = '28') => `2026-11-${day}T${time}:00+01:00`
const STUCK = 'The door of the apartment does not open. The keypad blinks red. I am standing in the staircase with my suitcase.'
const INSIDE = "I'm inside now, thank you."

type World = { casework: Casework; pg: Pg; locks: SimulatedLocks }
const world = (fn: (world: World) => Promise<void>) => () =>
  rolledBack(root, async (pg) => {
    const locks = simulatedLocks({ store: memoryLockStore(LOCKS), clock: fixedClock(at('18:30')) })
    await fn({ casework: createCasework({ pg, model: scriptedModel, tools: doorTools({ locks }) }), pg, locks })
  })

async function batteryDies({ casework, locks }: World) {
  const report = (r: 'battery_critical' | 'unreachable', time: string) =>
    casework.handle(event({ kind: 'system', source: 'lock' }, { type: 'device.reported', lockId: APARTMENT_LOCK, report: r }, at(time)))
  await locks.play(APARTMENT_LOCK, 'battery_critical')
  await report('battery_critical', '18:30')
  await locks.play(APARTMENT_LOCK, 'unreachable')
  await report('unreachable', '23:46')
}

type Run = { id: string; version_id: string; status: string; current_step_id: string | null; steps: { stepId: string; outcome: string }[] }
const runOf = async (pg: Pg, caseId: string) =>
  (await query<Run>(pg, `select id::text, version_id::text, status::text, current_step_id, steps from workflow_runs where case_id = $1 order by started_at`, [caseId]))[0]
const path = (run: Run) => run.steps.map((s) => `${s.stepId}:${s.outcome}`)
const caseOf = async (pg: Pg, caseId: string) =>
  (await query<{ status: string; needs_you_reason: string | null; handover_note: string | null }>(pg, `select status, needs_you_reason, handover_note from cases where id = $1`, [caseId]))[0]
const timeline = (pg: Pg, caseId: string) =>
  query<{ kind: string; summary: string }>(pg, `select kind, summary from events where case_id = $1 and visibility = 'internal' order by id`, [caseId])
const timer = (caseId: string, time: string) => event({ kind: 'system', source: 'timer' }, { type: 'time.passed', caseId, reason: 'wait_over' }, time)

/** The seeded lockout workflow, read back. */
async function seededLockout(pg: Pg): Promise<Workflow> {
  const [row] = await query<VersionColumns>(pg, `select trigger, graph, level, time_budget_seconds, limits from workflow_versions where id = $1`, [LOCKOUT_V1])
  const read = fromVersionColumns(row)
  if (!read.ok) throw new Error(read.issues.join('; '))
  return read.value
}

/** Publishes `workflow` as the lockout workflow's next version and makes it live. */
async function publish(pg: Pg, workflow: Workflow, number: number): Promise<string> {
  const c = toVersionColumns(workflow)
  const [v] = await query<{ id: string }>(
    pg,
    `insert into workflow_versions (workflow_id, number, status, trigger, graph, level, time_budget_seconds, limits, published_at)
     values ($1, $2, 'published', $3, $4, $5, $6, $7, now()) returning id::text`,
    [LOCKOUT, number, c.trigger, c.graph, c.level, c.time_budget_seconds, c.limits],
  )
  await query(pg, `update workflows set live_version_id = $1 where id = $2`, [v.id, LOCKOUT])
  return v.id
}

describe('S02: the lockout path runs from the seeded workflow', () => {
  it(
    'the dead lock: unlock fails, the key box code is given, and once Daniel is inside the case is resolved by the workflow',
    world(async (w) => {
      const { pg, casework } = w
      await batteryDies(w)
      const stuck = await casework.handle(said(DANIEL, STUCK, at('23:47')))
      const caseId = stuck.changed.cases[0]

      // The agent picked the lockout workflow; its code steps ran without the model.
      expect(stuck.replies.map((r) => r.text)).toEqual([
        'I tried to open the apartment door remotely, but its lock does not answer.',
        'The lock of your apartment door has no power, so please use the backup key. A key box is in the bike room of the courtyard (left side). The code of the key box is 2580. Take the key, open the door, and keep the key in the apartment: our team collects it. Tell me once you are inside.',
      ])
      let run = await runOf(pg, caseId)
      expect({ version: run.version_id, status: run.status, path: path(run), on: run.current_step_id }).toEqual({
        version: LOCKOUT_V1,
        status: 'running',
        path: ['unlock:failed', 'key_box:worked'],
        on: 'guest_inside',
      })
      expect((await timeline(pg, caseId)).filter((e) => e.kind.startsWith('workflow') || e.kind === 'rule_followed').map((e) => e.summary)).toEqual([
        'Following workflow "Guest can\'t get in" v1',
        'Following "Locked out"',
        'Unlock the door: failed',
        'Give the key box code: worked',
      ])

      // "Which code?" does not count as being inside: the run keeps waiting, the agent answers as usual.
      const again = await casework.handle(said(DANIEL, 'I found the box in the bike room. Which code?', at('23:52')))
      expect(again.replies.map((r) => r.text.includes('2580'))).toEqual([true])
      expect((await runOf(pg, caseId)).current_step_id).toBe('guest_inside')

      const inside = await casework.handle(said(DANIEL, INSIDE, at('23:55')))
      expect(inside.replies.map((r) => r.text)).toEqual(['Glad you are in. Have a good stay!'])
      run = await runOf(pg, caseId)
      expect({ status: run.status, path: path(run) }).toEqual({ status: 'resolved', path: ['unlock:failed', 'key_box:worked', 'guest_inside:worked', 'resolve:worked'] })
      // The backup key is not back yet: its job keeps the case open (user scenario 1, Done when).
      expect((await caseOf(pg, caseId)).status).toBe('in_progress')
    }),
  )

  it(
    'the lock still answers: the door opens and the key box is never given',
    world(async ({ pg, casework }) => {
      const stuck = await casework.handle(said(DANIEL, STUCK, at('22:30')))
      const caseId = stuck.changed.cases[0]
      expect(stuck.replies.map((r) => r.text)).toEqual(['I opened the apartment door for you remotely. Please push it open now, and tell me once you are inside.'])
      await casework.handle(said(DANIEL, INSIDE, at('22:33')))
      expect(path(await runOf(pg, caseId))).toEqual(['unlock:worked', 'guest_inside:worked', 'resolve:worked'])
      expect((await caseOf(pg, caseId)).status).toBe('resolved')
    }),
  )

  it(
    'no answer within the wait: the timer moves the run on its timed-out edge, to a person with what was tried',
    world(async ({ pg, casework }) => {
      const caseId = (await casework.handle(said(DANIEL, STUCK, at('22:30')))).changed.cases[0]
      await casework.handle(timer(caseId, at('22:41')))
      const run = await runOf(pg, caseId)
      expect({ status: run.status, path: path(run) }).toEqual({ status: 'handed_to_person', path: ['unlock:worked', 'guest_inside:timed_out', 'hand_over:worked'] })
      const kase = await caseOf(pg, caseId)
      expect(kase.status).toBe('needs_you')
      expect(kase.handover_note).toContain('Unlock the door (worked), Guest confirms they are in (timed out)')
    }),
  )

  it(
    'a run older than the workflow\'s limit goes to a person, whatever step it is on',
    world(async ({ pg, casework }) => {
      const caseId = (await casework.handle(said(DANIEL, STUCK, at('22:30')))).changed.cases[0]
      await casework.handle(timer(caseId, at('23:01'))) // 31 minutes: past handToPersonAfterMinutes (30)
      expect((await runOf(pg, caseId)).status).toBe('handed_to_person')
      expect((await caseOf(pg, caseId)).handover_note).toContain('ran longer than 30 min')
    }),
  )

  it(
    'the workflow\'s unlock limit holds in code: with one unlock per stay, the second case gets no remote opening',
    world(async ({ pg, casework, locks }) => {
      await publish(pg, { ...(await seededLockout(pg)), limits: { unlocksPerStay: 1, maxCompensationEur: 0, handToPersonAfterMinutes: 30 } }, 2)
      const first = (await casework.handle(said(DANIEL, STUCK, at('22:30')))).changed.cases[0]
      await casework.handle(said(DANIEL, INSIDE, at('22:32')))
      expect((await caseOf(pg, first)).status).toBe('resolved')

      const second = (await casework.handle(said(DANIEL, STUCK, at('22:50')))).changed.cases[0]
      const unlocks = (await query<{ data: { result: string; reason?: string } }>(pg, `select data from events where case_id = $1 and kind = 'door_unlock' and visibility = 'internal'`, [second])).map((e) => e.data)
      expect(unlocks).toEqual([expect.objectContaining({ result: 'refused', reason: 'limit_reached' })])
      expect((await locks.status(APARTMENT_LOCK))?.battery).toBe(8) // opened once, by the first case
      expect(path(await runOf(pg, second))).toEqual(['unlock:failed', 'key_box:failed', 'urgent_job:worked', 'night_phone:worked', 'hand_over:worked'])
      expect((await caseOf(pg, second)).status).toBe('needs_you')
    }),
  )
})

describe('versions', () => {
  it(
    'a case keeps the version it started with; the next case follows the newly published one',
    world(async ({ pg, casework }) => {
      const before = (await casework.handle(said(DANIEL, STUCK, at('22:30')))).changed.cases[0]
      // An admin changes the last step's words and publishes v2 while Daniel's first case still runs v1.
      const v1 = await seededLockout(pg)
      const v2 = await publish(pg, { ...v1, steps: v1.steps.map((s) => (s.id === 'resolve' ? ({ ...s, fields: { guestLine: 'Welcome home, Daniel!' } } as Step) : s)) }, 2)

      const firstInside = await casework.handle(said(DANIEL, INSIDE, at('22:32')))
      expect(firstInside.replies.map((r) => r.text)).toEqual(['Glad you are in. Have a good stay!'])
      expect((await runOf(pg, before)).version_id).toBe(LOCKOUT_V1)

      const after = (await casework.handle(said(DANIEL, STUCK, at('22:50')))).changed.cases[0]
      const secondInside = await casework.handle(said(DANIEL, INSIDE, at('22:52')))
      expect(secondInside.replies.map((r) => r.text)).toEqual(['Welcome home, Daniel!'])
      expect((await runOf(pg, after)).version_id).toBe(v2)
    }),
  )

  it(
    'a step changed in a new version changes what the agent does: v2 hands to a person before trying the door',
    world(async ({ pg, casework, locks }) => {
      const v1 = await seededLockout(pg)
      await publish(pg, { ...v1, start: 'hand_over' }, 2)
      const caseId = (await casework.handle(said(DANIEL, STUCK, at('22:30')))).changed.cases[0]
      expect(path(await runOf(pg, caseId))).toEqual(['hand_over:worked'])
      expect((await locks.status(APARTMENT_LOCK))?.battery).toBe(9) // nothing opened
      expect((await caseOf(pg, caseId)).status).toBe('needs_you')
    }),
  )
})

describe('who holds the conversation', () => {
  it(
    'a colleague taking over stops the run: the agent drafts for them and no step runs',
    world(async (w) => {
      const { pg, casework } = w
      await batteryDies(w)
      const caseId = (await casework.handle(said(DANIEL, STUCK, at('23:47')))).changed.cases[0]
      await casework.handle(event(admin(), { type: 'staff.tookOver', caseId }, at('23:50')))
      expect((await runOf(pg, caseId)).status).toBe('stopped')
      const inside = await casework.handle(said(DANIEL, INSIDE, at('23:55')))
      expect(inside.replies).toEqual([])
      expect(await openDrafts(pg, caseId)).toHaveLength(1)
      expect(path(await runOf(pg, caseId))).toEqual(['unlock:failed', 'key_box:worked'])
    }),
  )
})

describe('a person has the case', () => {
  /** v2 of the lockout workflow hands to a person at once. */
  const handsOver = async (pg: Pg) => publish(pg, { ...(await seededLockout(pg)), start: 'hand_over' }, 2)

  it(
    'while a colleague holds the conversation, no workflow starts and no step acts for them',
    world(async ({ pg, casework, locks }) => {
      await handsOver(pg)
      const caseId = (await casework.handle(said(DANIEL, 'The wifi does not work.', at('22:20')))).changed.cases[0]
      await casework.handle(event(admin(), { type: 'staff.tookOver', caseId }, at('22:25')))
      const stuck = await casework.handle(said(DANIEL, STUCK, at('22:30')))

      expect({ replies: stuck.replies, run: await runOf(pg, caseId) }).toEqual({ replies: [], run: undefined })
      expect((await locks.status(APARTMENT_LOCK))?.battery).toBe(9)
      expect(await query(pg, `select status::text, taken_over_by_id from cases where id = $1`, [caseId])).toEqual([{ status: 'in_progress', taken_over_by_id: AYLIN }])
    }),
  )

  it(
    'while the case waits in Needs you, no workflow starts either',
    world(async ({ pg, casework }) => {
      const caseId = (await casework.handle(said(DANIEL, 'The wifi does not work.', at('22:20')))).changed.cases[0]
      await casework.handle(said(DANIEL, 'I want to talk to a person please.', at('22:25')))
      expect((await caseOf(pg, caseId)).status).toBe('needs_you')
      await casework.handle(said(DANIEL, STUCK, at('22:30')))
      expect(await runOf(pg, caseId)).toBeUndefined()
    }),
  )
})

describe('waits that end on an event', () => {
  /** The lockout workflow, starting with `first` steps, then resolving or handing over. */
  const startingWith = async (pg: Pg, ...first: Step[]) => {
    const v1 = await seededLockout(pg)
    await publish(pg, { ...v1, start: first[0].id, steps: [...first, ...v1.steps] }, 2)
  }
  const waitFor = (id: string, what: 'device.reported' | 'partner.reported' | 'time.passed' | 'job.changed', next: Record<string, string> = { worked: 'resolve', timed_out: 'hand_over' }): Step =>
    ({ id, type: 'wait', title: `Wait for ${what}`, fields: { for: what, what: '', minutes: 20 }, next }) as Step
  const urgentJob = (next: string): Step =>
    ({ id: 'job', type: 'open_job', title: 'Open a job', fields: { kind: 'repair', team: 'property_management', urgency: 'high', scope: 'unit', title: 'Check the door' }, next: { worked: next } }) as Step

  it(
    'a wait for a lock report moves on when the lock of the guest\'s stay reports',
    world(async ({ pg, casework }) => {
      await startingWith(pg, waitFor('lock', 'device.reported'))
      const caseId = (await casework.handle(said(DANIEL, STUCK, at('22:30')))).changed.cases[0]
      await casework.handle(event({ kind: 'system', source: 'lock' }, { type: 'device.reported', lockId: APARTMENT_LOCK, report: 'code_used' }, at('22:35')))
      expect(path(await runOf(pg, caseId))).toEqual(['lock:worked', 'resolve:worked'])
    }),
  )

  it(
    'a wait for a partner\'s report moves on when one comes about the case',
    world(async ({ pg, casework }) => {
      await startingWith(pg, waitFor('partner', 'partner.reported'))
      const caseId = (await casework.handle(said(DANIEL, STUCK, at('22:30')))).changed.cases[0]
      await casework.handle(event({ kind: 'system', source: 'world' }, { type: 'partner.reported', caseId, from: 'Schlüsseldienst Berlin', channel: 'phone', text: 'We are there in 20 minutes.' }, at('22:35')))
      expect(path(await runOf(pg, caseId))).toEqual(['partner:worked', 'resolve:worked'])
    }),
  )

  it(
    'a wait for the timer works once its time is up, rather than timing out',
    world(async ({ pg, casework }) => {
      await startingWith(pg, waitFor('later', 'time.passed'))
      const caseId = (await casework.handle(said(DANIEL, STUCK, at('22:30')))).changed.cases[0]
      await casework.handle(timer(caseId, at('22:51')))
      expect(path(await runOf(pg, caseId))).toEqual(['later:worked', 'resolve:worked'])
    }),
  )

  it(
    'a wait for the work to be done moves on at once when a step before closed the last job',
    world(async ({ pg, casework }) => {
      const close = { id: 'close', type: 'update_job', title: 'Close the job', fields: { job: 'job', change: 'close', reason: 'Fixed remotely' }, next: { worked: 'done' } } as Step
      await startingWith(pg, urgentJob('close'), close, waitFor('done', 'job.changed'))
      const caseId = (await casework.handle(said(DANIEL, STUCK, at('22:30')))).changed.cases[0]
      expect(path(await runOf(pg, caseId))).toEqual(['job:worked', 'close:worked', 'done:worked', 'resolve:worked'])
    }),
  )

  it(
    'a wait for the work to be done moves on when the agent closes the last job',
    world(async ({ pg, casework }) => {
      await startingWith(pg, urgentJob('done'), waitFor('done', 'job.changed'))
      const opened = await casework.handle(said(DANIEL, STUCK, at('22:30')))
      const [caseId, jobId] = [opened.changed.cases[0], opened.changed.jobs[0]]
      const agent = createCasework({ pg, model: { name: 'fixed', decide: async () => [{ name: 'updateJob', args: { jobId, change: 'close', report: 'The guest got in with the code' } }] } })
      await agent.handle(said(DANIEL, 'It worked with the code now.', at('22:35')))
      expect(path(await runOf(pg, caseId))).toEqual(['job:worked', 'done:worked', 'resolve:worked'])
    }),
  )
})

describe('no workflow fits', () => {
  it(
    'the agent handles the case freely, and once it is resolved drafts a workflow from what it did, waiting for approval',
    world(async ({ pg, casework }) => {
      const opened = await casework.handle(said(ANNA, 'The wifi does not work at all.', at('10:20')))
      const caseId = opened.changed.cases[0]
      const jobId = opened.changed.jobs[0]
      expect(await runOf(pg, caseId)).toBeUndefined()
      for (const change of [{ kind: 'take' }, { kind: 'stage', stage: 'on_site' }, { kind: 'report', outcome: 'fixed_on_site', report: 'Router replaced' }]) {
        expect((await casework.handle(event(management(SOPHIE), { type: 'job.changed', jobId, change }, at('11:00')))).refused).toBeUndefined()
      }
      await casework.handle(said(ANNA, 'It works again, thanks!', at('11:30')))
      expect((await caseOf(pg, caseId)).status).toBe('resolved')

      const [draft] = await query<VersionColumns & { status: string; source: string; number: number; name: string; live_version_id: string | null }>(
        pg,
        `select v.trigger, v.graph, v.level, v.time_budget_seconds, v.limits, v.status, v.source, v.number, w.name, w.live_version_id
         from workflow_versions v join workflows w on w.id = v.workflow_id where v.drafted_from_case_id = $1`,
        [caseId],
      )
      expect({ status: draft.status, source: draft.source, number: draft.number, live: draft.live_version_id }).toEqual({
        status: 'waiting_for_approval',
        source: 'drafted_by_agent',
        number: 1,
        live: null,
      })
      const read = fromVersionColumns(draft)
      expect(read.ok && validate(read.value)).toEqual([])
      expect(read.ok && read.value.steps.map((s) => `${s.type}${s.type === 'open_job' ? `:${s.fields.team}:${s.fields.urgency}` : ''}`)).toEqual([
        'open_job:property_management:medium',
        'wait',
        'resolve_case',
        'hand_to_person',
      ])
      expect(read.ok && read.value.trigger).toMatchObject({ event: 'guest.said', topic: 'wifi' })
      // Colleagues who may not read the case read the playbook: the guest's own words stay out of it.
      expect(read.ok && read.value.trigger.condition).not.toContain('does not work at all')
      expect((await timeline(pg, caseId)).map((e) => e.kind)).toContain('workflow_drafted')
    }),
  )

  it(
    'a case that followed a workflow drafts none',
    world(async ({ pg, casework }) => {
      const caseId = (await casework.handle(said(DANIEL, STUCK, at('22:30')))).changed.cases[0]
      await casework.handle(said(DANIEL, INSIDE, at('22:33')))
      expect((await caseOf(pg, caseId)).status).toBe('resolved')
      expect(await query(pg, `select 1 from workflow_versions where drafted_from_case_id = $1`, [caseId])).toEqual([])
    }),
  )
})
