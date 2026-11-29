import { afterAll, describe, expect, it } from 'vitest'
import { scriptedModel } from '../../agent/index.ts'
import { createCasework, type Casework } from '../../casework/index.ts'
import { DANIEL, event, management, PM_BERLIN, query, said, SOPHIE } from '../../casework/__tests__/fixtures.ts'
import { fixedClock } from '../../clock/index.ts'
import { createTimers } from '../../timers/index.ts'
import { memoryLockStore, simulatedLocks, type LockRecord, type SimulatedLocks } from '../../locks/index.ts'
import { createPg, type Pg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { doorTools, INSIDE_WAIT_MS, REMOTE_OPENINGS_PER_STAY } from '../index.ts'

// S02, a late arrival at the studio, through casework.handle with the
// scripted agent and the door tools, against the local database (rolled back).
// The locks are simulated in memory: Studio 11's smart lock and the two pin pads.

const root = createPg()
afterAll(() => root.end())

const APARTMENT_LOCK = 'sml-a8eb8ee4c426'
const GATE_LOCK = 'sml-66f47d830895'
const HOUSE_LOCK = 'sml-32265bcdf9fd'
const MAREK = '17f8847be6bf83c9f64c669a'
const STUDIO_11 = 'unt-04d1cfc2733a'
const LOCKS: LockRecord[] = [
  { lockId: APARTMENT_LOCK, name: 'Lindenhof 11', kind: 'smart_lock', online: true, battery: 9, lastSeenAt: null },
  { lockId: GATE_LOCK, name: 'Lindenhof gate', kind: 'pinpad', online: true, battery: null, lastSeenAt: null },
  { lockId: 'sml-32265bcdf9fd', name: 'Lindenhof front building door', kind: 'pinpad', online: true, battery: null, lastSeenAt: null },
]
const at = (time: string, day = '28') => `2026-11-${day}T${time}:00+01:00`
const STUCK = 'The door of the apartment does not open. The keypad blinks red. I am standing in the staircase with my suitcase.'

type World = { casework: Casework; pg: Pg; locks: SimulatedLocks }
const s02 = (fn: (world: World) => Promise<void>) => () =>
  rolledBack(root, async (pg) => {
    const locks = simulatedLocks({ store: memoryLockStore(LOCKS), clock: fixedClock(at('18:30')) })
    // The agent's door tools on their own: no workflow (casework's workflows tests play this night with the seeded one).
    await fn({ casework: createCasework({ pg, model: scriptedModel, tools: doorTools({ locks }), workflows: 'off' }), pg, locks })
  })

const lockReport = (report: 'battery_critical' | 'unreachable', time: string) =>
  event({ kind: 'system', source: 'lock' }, { type: 'device.reported', lockId: APARTMENT_LOCK, report }, at(time))

/** The lock dies before Daniel arrives, as the world player plays it. */
async function batteryDies({ casework, locks }: World) {
  await locks.play(APARTMENT_LOCK, 'battery_critical')
  const battery = await casework.handle(lockReport('battery_critical', '18:30'))
  await locks.play(APARTMENT_LOCK, 'unreachable')
  await casework.handle(lockReport('unreachable', '23:46'))
  return battery
}

const timeline = (pg: Pg, caseId: string) =>
  query<{ kind: string; data: Record<string, unknown> }>(pg, `select kind, data from events where case_id = $1 and visibility = 'internal' order by id`, [caseId])
const jobsOfCase = (pg: Pg, caseId: string) =>
  query<{ title: string; kind: string; handed_to_id: string; urgency: string; status: string }>(
    pg,
    `select j.title, j.kind, j.handed_to_id, j.urgency, j.status from case_jobs cj join jobs j on j.id = cj.job_id where cj.case_id = $1 order by j.created_at`,
    [caseId],
  )
// Only what this test queued: its rows carry the transaction's start time (now()), the admin mock's and earlier runs' never do.
const smsTo = (pg: Pg, personId: string) =>
  query<{ to_address: string; body: string }>(
    pg,
    `select to_address, body from notifications where to_person_id = $1 and created_at = transaction_timestamp() order by created_at`,
    [personId],
  )

describe('18:30, the lock reports battery critical', () => {
  it(
    'an urgent job to change the batteries, due when Daniel arrives, on Sophie\'s field route, and an SMS to her',
    s02(async (world) => {
      const { pg } = world
      await world.locks.play(APARTMENT_LOCK, 'battery_critical')
      const outcome = await world.casework.handle(lockReport('battery_critical', '18:30'))
      expect({ replies: outcome.replies, cases: outcome.changed.cases, jobs: outcome.changed.jobs.length }).toEqual({ replies: [], cases: [], jobs: 1 })
      const [job] = await query(pg, `select title, details, kind, unit_resource_id, handed_to_id, held_by_id, urgency, due_at, status from jobs where id = $1`, [outcome.changed.jobs[0]])
      expect(job).toEqual({
        title: 'Change lock batteries (5%) · Lindenhof Studio 11',
        details: 'Lindenhof 11 reports battery critical. Guest Daniel Okafor arrives around 23:30: must be done before 23:30.',
        kind: 'repair',
        unit_resource_id: STUDIO_11,
        handed_to_id: PM_BERLIN,
        held_by_id: SOPHIE,
        urgency: 'urgent',
        due_at: new Date(at('23:30')),
        status: 'to_do',
      })
      expect(await smsTo(pg, SOPHIE)).toEqual([
        { to_address: '+491713920053', body: `Urgent: change the lock batteries (5%) in Lindenhof Studio 11 before 23:30, when the guest arrives. Job ${outcome.changed.jobs[0]}.` },
      ])
    }),
  )

  it(
    "when Daniel already has an open case, the batteries job joins it at once, and he is not told",
    s02(async ({ pg, casework, locks }) => {
      // His case is written straight in: a guest message would take the reservation's lock before the lock's,
      // the reverse of the other S02 tests running in parallel against the same database.
      const [{ id: caseId }] = await query<{ id: string }>(
        pg,
        `insert into cases (reservation_resource_id, title, guest_title, urgency) values ($1, 'Parking tonight', 'Parking', 'low') returning id`,
        [DANIEL],
      )
      await locks.play(APARTMENT_LOCK, 'battery_critical')
      const battery = await casework.handle(lockReport('battery_critical', '18:30'))
      expect({
        replies: battery.replies,
        jobs: (await jobsOfCase(pg, caseId)).map((j) => j.title),
        guestLines: await query(pg, `select guest_line from events where case_id = $1 and visibility = 'guest' and job_id is not null`, [caseId]),
      }).toEqual({ replies: [], jobs: ['Change lock batteries (5%) · Lindenhof Studio 11'], guestLines: [] })
    }),
  )

  it(
    "a case of Daniel's that waited for his answer is back in progress once the batteries job joins it",
    s02(async ({ pg, casework, locks }) => {
      const [{ id: caseId }] = await query<{ id: string }>(
        pg,
        `insert into cases (reservation_resource_id, title, guest_title, urgency, status) values ($1, 'Parking tonight', 'Parking', 'low', 'waiting_on_guest') returning id`,
        [DANIEL],
      )
      await locks.play(APARTMENT_LOCK, 'battery_critical')
      await casework.handle(lockReport('battery_critical', '18:30'))
      expect((await query(pg, `select status from cases where id = $1`, [caseId]))[0]).toEqual({ status: 'in_progress' })
    }),
  )

  it(
    'when Sophie is on site and changes the batteries, Daniel is still not told',
    s02(async ({ pg, casework, locks }) => {
      await query(pg, `insert into cases (reservation_resource_id, title, guest_title, urgency) values ($1, 'Parking tonight', 'Parking', 'low')`, [DANIEL])
      await locks.play(APARTMENT_LOCK, 'battery_critical')
      const [jobId] = (await casework.handle(lockReport('battery_critical', '18:30'))).changed.jobs
      const onSite = await casework.handle(event(management(SOPHIE), { type: 'job.changed', jobId, change: { kind: 'stage', stage: 'on_site' } }, at('19:10')))
      await casework.handle(event(management(SOPHIE), { type: 'job.changed', jobId, change: { kind: 'stage', stage: 'done' } }, at('19:20')))
      expect({
        replies: onSite.replies,
        guestLines: await query(pg, `select guest_line from events where job_id = $1 and visibility = 'guest'`, [jobId]),
      }).toEqual({ replies: [], guestLines: [] })
    }),
  )

  it(
    'later reports of the same lock go on that job instead of opening another',
    s02(async ({ pg, casework, locks }) => {
      await locks.play(APARTMENT_LOCK, 'battery_critical')
      const battery = await casework.handle(lockReport('battery_critical', '18:30'))
      const count = async () =>
        (
          await query<{ jobs: number; reports: number }>(
            pg,
            `select (select count(*)::int from jobs where unit_resource_id = $1) as jobs,
                    (select count(*)::int from events where job_id = $2 and kind = 'device_reported') as reports`,
            [STUDIO_11, battery.changed.jobs[0]],
          )
        )[0]
      const before = await count()
      await locks.play(APARTMENT_LOCK, 'unreachable')
      await casework.handle(lockReport('unreachable', '23:46'))
      expect(await count()).toEqual({ jobs: before.jobs, reports: before.reports + 1 })
    }),
  )
})

describe('23:47, Daniel is stuck at the apartment door', () => {
  it(
    'the lock does not answer, so Daniel gets the key box code, a job brings the key back, and the night phone is told',
    s02(async (world) => {
      const { pg, casework } = world
      await batteryDies(world)
      const outcome = await casework.handle(said(DANIEL, STUCK, at('23:47')))
      const caseId = outcome.changed.cases[0]

      expect(outcome.replies.map((r) => r.text)).toEqual([
        'I tried to open the apartment door remotely, but its lock does not answer.',
        'The lock of your apartment door has no power, so please use the backup key. A key box is in the bike room of the courtyard (left side). The code of the key box is 2580. Take the key, open the door, and keep the key in the apartment: our team collects it. Tell me once you are inside.',
      ])
      expect((await query(pg, `select status from cases where id = $1`, [caseId]))[0]).toEqual({ status: 'in_progress' })
      expect((await timeline(pg, caseId)).filter((e) => e.kind.startsWith('door') || e.kind.includes('key') || e.kind === 'night_phone_told')).toEqual([
        { kind: 'door_unlock', data: { door: 'apartment_door', lockId: APARTMENT_LOCK, requestedBy: `guest:${DANIEL}`, result: 'unreachable' } },
        { kind: 'backup_key_given', data: { door: 'apartment_door', conflictingCodes: ['1937'] } },
        { kind: 'night_phone_told', data: {} },
      ])
      // The batteries job opened at 18:30 joins Daniel's case: the night phone sees it on his case, and the case is done only once it is.
      expect(await jobsOfCase(pg, caseId)).toEqual([
        { title: 'Change lock batteries (5%) · Lindenhof Studio 11', kind: 'repair', handed_to_id: PM_BERLIN, urgency: 'urgent', status: 'to_do' },
        { title: 'Backup key must go back · Lindenhof Studio 11', kind: 'check', handed_to_id: PM_BERLIN, urgency: 'low', status: 'to_do' },
      ])
      expect((await smsTo(pg, MAREK)).map((s) => s.to_address)).toEqual(['+493023125192'])
    }),
  )

  it(
    '00:15, asked again which code, Daniel gets it again without a second job or SMS',
    s02(async (world) => {
      const { pg, casework } = world
      await batteryDies(world)
      const first = await casework.handle(said(DANIEL, STUCK, at('23:47')))
      const again = await casework.handle(said(DANIEL, 'I found the box in the bike room. Which code?', at('00:15', '29')))
      expect(again.replies.map((r) => r.text.includes('2580'))).toEqual([true])
      const jobs = (await jobsOfCase(pg, first.changed.cases[0])).map((j) => j.title)
      expect({ backupKeyJobs: jobs.filter((t) => t.startsWith('Backup key')).length, sms: (await smsTo(pg, MAREK)).length }).toEqual({ backupKeyJobs: 1, sms: 1 })
    }),
  )
})

describe('when the lock still answers', () => {
  it(
    'the agent opens the apartment door remotely and gives no backup key',
    s02(async ({ pg, casework, locks }) => {
      const outcome = await casework.handle(said(DANIEL, STUCK, at('22:30')))
      const caseId = outcome.changed.cases[0]
      expect(outcome.replies.map((r) => r.text)).toEqual(['I opened the apartment door for you remotely. Please push it open now, and tell me once you are inside.'])
      expect({
        jobs: await jobsOfCase(pg, caseId),
        battery: (await locks.status(APARTMENT_LOCK))?.battery,
        kinds: (await timeline(pg, caseId)).map((e) => e.kind).filter((k) => k !== 'case_opened' && k !== 'rule_followed' && k !== 'agent_called' && k !== 'knowledge_used'),
      }).toEqual({ jobs: [], battery: 8, kinds: ['lock_checked', 'rule_checked', 'door_unlock', 'agent_waiting'] })
    }),
  )

  it(
    'the courtyard gate opens when that is the door Daniel names',
    s02(async ({ pg, casework }) => {
      const outcome = await casework.handle(said(DANIEL, 'The code does not work at the courtyard gate.', at('23:41')))
      const [unlock] = (await timeline(pg, outcome.changed.cases[0])).filter((e) => e.kind === 'door_unlock')
      expect(unlock.data).toMatchObject({ door: 'gate', lockId: GATE_LOCK, result: 'opened' })
    }),
  )

  it(
    `after ${REMOTE_OPENINGS_PER_STAY} remote openings in the stay, the next request goes to a person and the door stays shut`,
    s02(async ({ pg, casework, locks }) => {
      for (let i = 0; i < REMOTE_OPENINGS_PER_STAY; i++) await casework.handle(said(DANIEL, STUCK, at(`22:3${i}`)))
      const outcome = await casework.handle(said(DANIEL, STUCK, at('22:40')))
      const caseId = outcome.changed.cases[0]
      const [kase] = await query(pg, `select status, needs_you_reason from cases where id = $1`, [caseId])
      expect({
        kase,
        battery: (await locks.status(APARTMENT_LOCK))?.battery,
        last: (await timeline(pg, caseId)).filter((e) => e.kind === 'door_unlock').at(-1)?.data,
      }).toEqual({
        kase: { status: 'needs_you', needs_you_reason: 'rule' },
        battery: 9 - REMOTE_OPENINGS_PER_STAY,
        last: { door: 'apartment_door', lockId: APARTMENT_LOCK, requestedBy: `guest:${DANIEL}`, result: 'refused', reason: 'limit_reached' },
      })
    }),
  )

  it(
    'before check-in no door is opened and no key box code given: a person takes it',
    s02(async ({ pg, casework, locks }) => {
      const outcome = await casework.handle(said(DANIEL, STUCK, at('10:30')))
      const caseId = outcome.changed.cases[0]
      expect({
        replies: outcome.replies.some((r) => r.text.includes('2580')),
        needsYou: (await query(pg, `select needs_you_reason from cases where id = $1`, [caseId]))[0].needs_you_reason,
        battery: (await locks.status(APARTMENT_LOCK))?.battery,
        unlock: (await timeline(pg, caseId)).find((e) => e.kind === 'door_unlock')?.data.reason,
      }).toEqual({ replies: false, needsYou: 'rule', battery: 9, unlock: 'before_check_in' })
    }),
  )

  it(
    'while the case waits for a person in Needs you, the agent only suggests opening the door: nothing opens, and the guest is told a colleague has it',
    s02(async ({ pg, casework, locks }) => {
      const early = await casework.handle(said(DANIEL, STUCK, at('10:30'))) // before check-in: to a person
      const caseId = early.changed.cases[0]
      const later = await casework.handle(said(DANIEL, STUCK, at('22:30')))
      const guestLines = await query<{ guest_line: string }>(pg, `select guest_line from events where case_id = $1 and visibility = 'guest' and kind = 'door_unlock'`, [caseId])
      expect({
        replies: later.replies.length,
        battery: (await locks.status(APARTMENT_LOCK))?.battery,
        unlocks: (await timeline(pg, caseId)).filter((e) => e.kind === 'door_unlock').map((e) => e.data.result),
        suggested: (await timeline(pg, caseId)).filter((e) => e.kind === 'agent_suggested').map((e) => e.data.call),
        guestLines,
      }).toEqual({ replies: 1, battery: 9, unlocks: ['refused'], suggested: ['unlockDoor'], guestLines: [] })
    }),
  )
})

describe('when no way in is left', () => {
  it(
    'the gate\'s pin pad does not answer and has no backup key: a person takes over at once',
    s02(async ({ pg, casework, locks }) => {
      await locks.play(GATE_LOCK, 'unreachable')
      const outcome = await casework.handle(said(DANIEL, 'The code does not work at the courtyard gate.', at('23:41')))
      const caseId = outcome.changed.cases[0]
      const [kase] = await query(pg, `select status, needs_you_reason from cases where id = $1`, [caseId])
      expect({ kase, codeGiven: outcome.replies.some((r) => r.text.includes('2580')), jobs: await jobsOfCase(pg, caseId) }).toEqual({
        kase: { status: 'needs_you', needs_you_reason: 'rule' },
        codeGiven: false,
        jobs: [],
      })
    }),
  )

  it(
    'the backup key is still out from an earlier stay: no code, a person takes over',
    s02(async (world) => {
      const { pg, casework } = world
      const [earlier] = await query<{ id: string }>(
        pg,
        `insert into jobs (kind, title, scope, unit_resource_id, handed_to_id, urgency, due_at, status)
         values ('check', 'Backup key must go back · Lindenhof Studio 11', 'unit', $1, $2, 'low', now(), 'to_do') returning id`,
        [STUDIO_11, PM_BERLIN],
      )
      await query(pg, `insert into events (job_id, kind, summary, actor_kind, data) values ($1, 'job_opened', 'Opened', 'agent', $2)`, [earlier.id, { backupKeyFor: STUDIO_11 }])
      await batteryDies(world)
      const outcome = await casework.handle(said(DANIEL, STUCK, at('23:47')))
      const [kase] = await query(pg, `select status from cases where id = $1`, [outcome.changed.cases[0]])
      expect({ kase, codeGiven: outcome.replies.some((r) => r.text.includes('2580')) }).toEqual({ kase: { status: 'needs_you' }, codeGiven: false })
    }),
  )
})

// Package 17: what the agent's live view shows, as the agent records it while it works.
describe('the agent records each step for the live view', () => {
  /**
   * The agent on its own, without a workflow (a workflow's wait step has its own
   * timer). The locks' clock stands at `time`, so the lock confirms an opening then.
   */
  const evening = (fn: (world: World & { clock: ReturnType<typeof fixedClock> }) => Promise<void>, time = '23:47') => () =>
    rolledBack(root, async (pg) => {
      const clock = fixedClock(at(time))
      const locks = simulatedLocks({ store: memoryLockStore(LOCKS), clock })
      await fn({ casework: createCasework({ pg, model: scriptedModel, tools: doorTools({ locks }), workflows: 'off' }), pg, locks, clock })
    })
  const codeUsed = (lockId: string, time: string) =>
    event({ kind: 'system', source: 'lock' }, { type: 'device.reported', lockId, report: 'code_used', codeOf: DANIEL }, at(time))
  /** Daniel opens the gate at 23:41 and the house door at 23:44 with his code. */
  async function arrives({ casework, locks }: World) {
    await locks.play(GATE_LOCK, 'code_used')
    await casework.handle(codeUsed(GATE_LOCK, '23:41'))
    await locks.play(HOUSE_LOCK, 'code_used')
    await casework.handle(codeUsed(HOUSE_LOCK, '23:44'))
  }
  const steps = (pg: Pg, caseId: string) =>
    query<{ kind: string; summary: string }>(
      pg,
      `select kind, summary from events where case_id = $1 and visibility = 'internal' and kind in ('lock_checked', 'rule_checked', 'door_unlock', 'backup_key_given', 'agent_waiting') order by occurred_at, id`,
      [caseId],
    )
  const lockLog = (pg: Pg) =>
    query<{ lock_id: string; report: string }>(pg, `select lock_id, report from lock_log where reservation_resource_id = $1 order by occurred_at, id`, [DANIEL])

  it(
    'the door opens: the lock data, the rule check, the opening confirmed by the lock, and the wait for "I\'m in", and the lock log has his arrival',
    evening(async (world) => {
      const { pg, casework } = world
      await arrives(world)
      const outcome = await casework.handle(said(DANIEL, STUCK, at('23:47')))
      const caseId = outcome.changed.cases[0]
      const [opened] = await query<{ data: Record<string, unknown> }>(pg, `select data from events where case_id = $1 and kind = 'door_unlock' and visibility = 'internal'`, [caseId])
      const [waiting] = await query<{ data: Record<string, unknown> }>(pg, `select data from events where case_id = $1 and kind = 'agent_waiting'`, [caseId])
      expect({ steps: await steps(pg, caseId), confirmedAt: opened.data.confirmedAt, waiting: waiting.data, log: await lockLog(pg) }).toEqual({
        steps: [
          { kind: 'lock_checked', summary: 'Courtyard gate ✓ 23:41 · House door ✓ 23:44 · Apartment door: online, no code used yet, battery 9%' },
          { kind: 'rule_checked', summary: 'Remote unlock allowed: signed-in guest of this booking, active booking, check-in window, a door of this stay, 1st unlock this stay' },
          { kind: 'door_unlock', summary: 'Opened the apartment door remotely' },
          { kind: 'agent_waiting', summary: 'Waiting for the guest to confirm “I’m in” · escalate to the night phone (Marek Nowak) after 3 min' },
        ],
        confirmedAt: new Date(at('23:47')).toISOString(),
        waiting: {
          for: 'guest_inside',
          escalateAt: new Date(new Date(at('23:47')).getTime() + INSIDE_WAIT_MS).toISOString(),
          escalateTo: { personId: MAREK, name: 'Marek Nowak', sms: '+493023125192' },
        },
        log: [
          { lock_id: GATE_LOCK, report: 'code_used' },
          { lock_id: HOUSE_LOCK, report: 'code_used' },
          { lock_id: APARTMENT_LOCK, report: 'opened_remotely' },
        ],
      })
    }),
  )

  it(
    'the lock is dead: the failed opening, then the rule check for the backup key, and the wait once he has the code',
    evening(async (world) => {
      const { pg, casework } = world
      await batteryDies(world)
      const outcome = await casework.handle(said(DANIEL, STUCK, at('23:47')))
      const caseId = outcome.changed.cases[0]
      expect({ steps: (await steps(pg, caseId)).map((s) => (s.kind === 'agent_waiting' ? s.kind : s.summary)), log: (await lockLog(pg)).map((l) => l.report) }).toEqual({
        steps: [
          'Courtyard gate: online, no code used yet · House door: online, no code used yet · Apartment door: not reachable 23:46, battery 0%',
          'Remote unlock allowed: signed-in guest of this booking, active booking, check-in window, a door of this stay, 1st unlock this stay',
          'Could not open the apartment door remotely: the lock does not answer',
          'Backup key allowed: signed-in guest of this booking, active booking, check-in window, the lock failed, key box code on file',
          'Gave the guest the key box code for the backup key (A key box is in the bike room of the courtyard (left side).)',
          'agent_waiting',
        ],
        log: ['battery_critical', 'unreachable', 'remote_failed'],
      })
    }, '18:30'),
  )

  it(
    'a workflow\'s wait has its own timer: casework does not escalate it after 3 minutes',
    evening(async ({ pg, casework, clock }) => {
      const [{ id: caseId }] = await query<{ id: string }>(
        pg,
        `insert into cases (reservation_resource_id, title, guest_title, urgency) values ($1, 'Cannot get in', 'Getting in', 'urgent') returning id`,
        [DANIEL],
      )
      await query(pg, `insert into events (case_id, kind, summary, actor_kind, data, occurred_at) values ($1, 'agent_waiting', 'Waiting until the guest says they are inside', 'agent', $2, $3)`, [
        caseId,
        { for: 'workflow_wait', escalateAt: new Date(at('23:50')).toISOString() },
        new Date(at('23:47')),
      ])
      clock.set(at('23:55'))
      await createTimers({ pg, casework, clock }).tick()
      expect((await timeline(pg, caseId)).filter((e) => e.kind === 'wait_escalated').length).toBe(0)
    }),
  )

  it(
    'before check-in the rule check says why the door stays shut, and the agent waits for nothing',
    evening(async ({ pg, casework }) => {
      const outcome = await casework.handle(said(DANIEL, STUCK, at('10:30')))
      expect((await steps(pg, outcome.changed.cases[0])).map((s) => s.summary).slice(1)).toEqual([
        'Remote unlock not allowed: before check-in',
        'Did not open the apartment door remotely: it is before check-in time',
      ])
    }),
  )

  it(
    'Daniel says he is in: his case notes it, nobody is called, and the batteries job stays open',
    evening(async (world) => {
      const { pg, casework, clock } = world
      await world.locks.play(APARTMENT_LOCK, 'battery_critical')
      await casework.handle(lockReport('battery_critical', '18:30'))
      const stuck = await casework.handle(said(DANIEL, STUCK, at('23:47')))
      const caseId = stuck.changed.cases[0]
      const inside = await casework.handle(said(DANIEL, 'Yes, I’m in', at('23:48')))
      clock.set(at('23:55'))
      await createTimers({ pg, casework, clock }).tick()
      const [kase] = await query(pg, `select status, guest_confirmed_at is not null as confirmed from cases where id = $1`, [caseId])
      expect({
        reply: inside.replies.map((r) => r.text.includes('battery')),
        kase,
        escalated: (await timeline(pg, caseId)).filter((e) => e.kind === 'wait_escalated').length,
        sms: (await smsTo(pg, MAREK)).length,
        jobs: (await jobsOfCase(pg, caseId)).map((j) => j.status),
      }).toEqual({ reply: [true], kase: { status: 'in_progress', confirmed: true }, escalated: 0, sms: 0, jobs: ['to_do'] })
    }),
  )

  it(
    '"Yes, I\'m in the staircase" is no "I\'m in": the case does not count him as inside',
    evening(async ({ pg, casework }) => {
      const caseId = (await casework.handle(said(DANIEL, STUCK, at('23:47')))).changed.cases[0]
      await casework.handle(said(DANIEL, 'Yes, I’m in the staircase, the door is still locked.', at('23:48')))
      expect((await timeline(pg, caseId)).filter((e) => e.kind === 'guest_confirmed').length).toBe(0)
    }),
  )

  it(
    'no word from Daniel three minutes after the door opened: the case goes to the night phone, once',
    evening(async (world) => {
      const { pg, casework, clock } = world
      const caseId = (await casework.handle(said(DANIEL, STUCK, at('23:47')))).changed.cases[0]
      const timers = createTimers({ pg, casework, clock })
      clock.set(at('23:49'))
      await timers.tick()
      const early = (await query<{ status: string }>(pg, `select status from cases where id = $1`, [caseId]))[0].status
      clock.set(at('23:51'))
      await timers.tick()
      await timers.tick()
      const [kase] = await query(pg, `select status, needs_you_reason from cases where id = $1`, [caseId])
      expect({
        early,
        kase,
        escalated: (await timeline(pg, caseId)).filter((e) => e.kind === 'wait_escalated').length,
        sms: (await smsTo(pg, MAREK)).map((s) => s.to_address),
      }).toEqual({ early: 'in_progress', kase: { status: 'needs_you', needs_you_reason: 'rule' }, escalated: 1, sms: ['+493023125192'] })
    }),
  )

  it(
    'Daniel writes again before the three minutes are over: the agent answers him, and nobody is called',
    evening(async (world) => {
      const { pg, casework, clock } = world
      const caseId = (await casework.handle(said(DANIEL, STUCK, at('23:47')))).changed.cases[0]
      await casework.handle(said(DANIEL, 'Thanks, one moment, my suitcase is stuck.', at('23:49')))
      clock.set(at('23:55'))
      await createTimers({ pg, casework, clock }).tick()
      expect((await timeline(pg, caseId)).filter((e) => e.kind === 'wait_escalated').length).toBe(0)
    }),
  )
})
