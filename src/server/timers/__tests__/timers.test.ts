import { afterAll, describe, expect, it } from 'vitest'
import { scriptedModel } from '../../agent/index.ts'
import { createCasework } from '../../casework/index.ts'
import { admin, event, GUEST_EXPERIENCE, management, PM_BERLIN, query } from '../../casework/__tests__/fixtures.ts'
import { fixedClock } from '../../clock/index.ts'
import { createPg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createTimers, GUEST_WAIT_MS, TAKE_WITHIN_MS, timersDue, type OpenJob } from '../index.ts'

const at = (time: string) => new Date(`2026-11-28T${time}:00+01:00`)
const job = (overrides: Partial<OpenJob> = {}): OpenJob => ({
  id: 'J-1',
  status: 'to_do',
  urgency: 'urgent',
  heldById: 'sophie',
  dueAt: at('23:30'),
  handedAt: at('18:30'),
  sent: { due: false, waitOver: false },
  ...overrides,
})
const reasons = (jobs: OpenJob[], now: Date) => timersDue({ jobs, cases: [], now }).map((t) => t.reason)

describe('which timers ran out', () => {
  it.each([
    ['nothing before the due time', [job()], at('23:29'), []],
    ['due at the due time', [job()], at('23:30'), ['due']],
    ['due once: not again after it was sent', [job({ sent: { due: true, waitOver: false } })], at('23:59'), []],
    ['a done job never', [job({ status: 'done' })], at('23:59'), []],
    ['a cancelled job never, also when nobody took it', [job({ status: 'cancelled', heldById: null })], at('23:59'), []],
    ['an urgent job nobody took, 15 minutes after it opened', [job({ heldById: null, dueAt: at('23:59') })], new Date(at('18:30').getTime() + TAKE_WITHIN_MS), ['wait_over']],
    ['not a minute earlier', [job({ heldById: null, dueAt: at('23:59') })], new Date(at('18:30').getTime() + TAKE_WITHIN_MS - 60_000), []],
    ['a low job nobody took is no hurry', [job({ heldById: null, urgency: 'low', dueAt: at('23:59') })], at('20:00'), []],
    ['a job waiting for a decision is not "not taken"', [job({ heldById: null, status: 'waiting', dueAt: at('23:59') })], at('20:00'), []],
    ['an urgent job past due and not taken: both', [job({ heldById: null, dueAt: at('18:30') })], at('19:00'), ['due', 'wait_over']],
  ])('%s', (_, jobs, now, expected) => {
    expect(reasons(jobs, now)).toEqual(expected)
  })

  it('an offer the guest has not answered runs out at its time, and only then', () => {
    const offer = { id: 'o-1', caseId: 'C-1', answerBy: at('14:45') }
    expect([at('14:44'), at('14:45')].map((now) => timersDue({ jobs: [], cases: [], offers: [offer], now }))).toEqual([
      [],
      [{ caseId: 'C-1', reason: 'wait_over', key: 'offer:o-1' }],
    ])
  })

  it('a garage space held for a payment: the reminder once, then the release, each with its own key', () => {
    const hold = { id: 'h-1', caseId: 'C-1', remindAt: at('12:40'), expiresAt: at('15:00'), reminded: false }
    expect({
      before: timersDue({ jobs: [], cases: [], holds: [hold], now: at('12:39') }),
      remind: timersDue({ jobs: [], cases: [], holds: [hold], now: at('12:40') }),
      reminded: timersDue({ jobs: [], cases: [], holds: [{ ...hold, reminded: true }], now: at('14:59') }),
      release: timersDue({ jobs: [], cases: [], holds: [{ ...hold, reminded: true }], now: at('15:00') }),
    }).toEqual({
      before: [],
      remind: [{ caseId: 'C-1', reason: 'wait_over', key: 'parking:h-1:remind' }],
      reminded: [],
      release: [{ caseId: 'C-1', reason: 'wait_over', key: 'parking:h-1:release' }],
    })
  })

  it('a case waiting on the guest for a day, once per wait', () => {
    const kase = { id: 'C-1', waitingSince: at('10:00'), sentWaitOver: false }
    const dayLater = new Date(at('10:00').getTime() + GUEST_WAIT_MS)
    expect({
      before: timersDue({ jobs: [], cases: [kase], now: new Date(dayLater.getTime() - 1) }),
      after: timersDue({ jobs: [], cases: [kase], now: dayLater }),
      sent: timersDue({ jobs: [], cases: [{ ...kase, sentWaitOver: true }], now: dayLater }),
    }).toEqual({ before: [], after: [{ caseId: 'C-1', reason: 'wait_over', key: `C-1:guest_wait:${at('10:00').getTime()}` }], sent: [] })
  })

  it.each([
    ['nothing while the wait runs and the limit is ahead', { waitingUntil: at('22:40'), handOverAt: at('23:00') }, at('22:39'), []],
    ['the wait ran out: one timer for this step and deadline', { waitingUntil: at('22:40'), handOverAt: at('23:00') }, at('22:40'), [`run:R-1:guest_inside:${at('22:40').getTime()}`]],
    ['past the hand-over limit: the limit timer only', { waitingUntil: at('22:40'), handOverAt: at('23:00') }, at('23:00'), ['run:R-1:limit']],
    ['a run waiting for nothing reaches its limit too', { waitingUntil: null, handOverAt: at('23:00') }, at('23:05'), ['run:R-1:limit']],
    ['a step the model works whose decision never came back: nothing before it is given up', { waitingUntil: null, givenUpAt: at('22:10'), handOverAt: at('23:00') }, at('22:09'), []],
    ['a step the model works whose decision never came back: one timer once it is given up', { waitingUntil: null, givenUpAt: at('22:10'), handOverAt: at('23:00') }, at('22:10'), [`run:R-1:guest_inside:given_up:${at('22:10').getTime()}`]],
  ])('a workflow run: %s', (_, times, now, keys) => {
    const run = { id: 'R-1', caseId: 'C-1', stepId: 'guest_inside', ...times }
    expect(timersDue({ jobs: [], cases: [], runs: [run], now }).map((t) => t.key)).toEqual(keys)
  })

  it('a job handed to another team gives that team its own 15 minutes, and its own timer', () => {
    const notTaken = { heldById: null, dueAt: at('23:59') }
    const [first] = timersDue({ jobs: [job(notTaken)], cases: [], now: at('18:45') })
    const handedOn = job({ ...notTaken, handedAt: at('19:00') })
    expect({
      before: timersDue({ jobs: [handedOn], cases: [], now: at('19:14') }),
      after: timersDue({ jobs: [handedOn], cases: [], now: at('19:15') }).map((t) => t.key === first.key),
    }).toEqual({ before: [], after: [false] })
  })

  it('a due time moved later is a new timer', () => {
    const [first] = timersDue({ jobs: [job()], cases: [], now: at('23:30') })
    const [moved] = timersDue({ jobs: [job({ dueAt: at('23:45') })], cases: [], now: at('23:45') })
    expect(first.key).not.toBe(moved.key)
  })
})

const root = createPg()
afterAll(() => root.end())

it('a tick sends time.passed through casework, which marks the job overdue once', () =>
  rolledBack(root, async (pg) => {
    const casework = createCasework({ pg, model: scriptedModel })
    const clock = fixedClock('2026-11-28T10:00:00+01:00')
    const opened = await casework.handle(
      event(management(), {
        type: 'job.opened',
        caseIds: [],
        job: { kind: 'check', title: 'Check the boiler room', target: { scope: 'unit', unitId: 'unt-04d1cfc2733a' }, handedToId: PM_BERLIN, urgency: 'high' },
      }, '2026-11-28T10:00:00+01:00'),
    )
    const jobId = opened.changed.jobs[0]
    const timers = createTimers({ pg, casework, clock })
    const kinds = async () =>
      (await query<{ kind: string }>(pg, `select kind from events where job_id = $1 and kind in ('job_overdue', 'wait_over') order by id`, [jobId])).map((e) => e.kind)

    clock.set('2026-11-28T10:14:00+01:00')
    await timers.tick()
    expect(await kinds()).toEqual([])

    clock.set('2026-11-28T10:15:00+01:00') // nobody took the high job within 15 minutes
    await timers.tick()
    expect(await kinds()).toEqual(['wait_over'])

    clock.set('2026-11-28T12:00:00+01:00') // two hours: past due
    await timers.tick()
    await timers.tick()
    expect(await kinds()).toEqual(['wait_over', 'job_overdue'])

    // Given a later due time, the job is overdue again once that one passes.
    await query(pg, `update jobs set due_at = '2026-11-28T14:00:00+01:00' where id = $1`, [jobId])
    clock.set('2026-11-28T13:59:00+01:00')
    await timers.tick()
    expect(await kinds()).toEqual(['wait_over', 'job_overdue'])
    clock.set('2026-11-28T14:00:00+01:00')
    await timers.tick()
    expect(await kinds()).toEqual(['wait_over', 'job_overdue', 'job_overdue'])
  }))

it('a job nobody took, handed to another team, is "not taken" again 15 minutes later', () =>
  rolledBack(root, async (pg) => {
    const casework = createCasework({ pg, model: { name: 'quiet', decide: async () => [] } })
    const clock = fixedClock('2026-11-28T10:00:00+01:00')
    const opened = await casework.handle(
      event(management(), {
        type: 'job.opened',
        caseIds: [],
        job: { kind: 'check', title: 'Check the boiler room', target: { scope: 'unit', unitId: 'unt-04d1cfc2733a' }, handedToId: PM_BERLIN, urgency: 'high' },
      }, '2026-11-28T10:00:00+01:00'),
    )
    const jobId = opened.changed.jobs[0]
    const timers = createTimers({ pg, casework, clock })
    const waits = async () => (await query(pg, `select 1 from events where job_id = $1 and kind = 'wait_over'`, [jobId])).length

    clock.set('2026-11-28T10:15:00+01:00')
    await timers.tick()
    const handed = await casework.handle(event(admin(), { type: 'job.changed', jobId, change: { kind: 'handTo', teamId: GUEST_EXPERIENCE } }, '2026-11-28T10:20:00+01:00'))
    expect(handed.refused).toBeUndefined()
    clock.set('2026-11-28T10:34:00+01:00')
    await timers.tick()
    expect(await waits()).toBe(1)
    clock.set('2026-11-28T10:36:00+01:00')
    await timers.tick()
    expect(await waits()).toBe(2)
  }))
