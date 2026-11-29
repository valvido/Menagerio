import { afterAll, describe, expect, it } from 'vitest'
import { scriptedModel } from '../../agent/index.ts'
import { createCasework } from '../../casework/index.ts'
import { ANNA, DANIEL, SOPHIE, said } from '../../casework/__tests__/fixtures.ts'
import { fixedClock } from '../../clock/index.ts'
import { createPg, type Pg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createDispatcher, fakeOutbox, MAX_ATTEMPTS, queueUrgentJobAlert } from '../index.ts'

// Against the local database (npm run db:reset), rolled back after each test.

const root = createPg()
afterAll(() => root.end())

const query = <T = Record<string, unknown>>(pg: Pg, text: string, params: unknown[] = []) =>
  pg.transaction(async (tx) => (await tx.unsafe(text, params as never[])) as unknown as T[])

const alertsFor = (pg: Pg, jobIds: string[]) =>
  query<{ channel: string; to_address: string; to_person_id: string; status: string }>(
    pg,
    `select channel, to_address, to_person_id, status from notifications where job_id = any($1) and channel = 'sms' order by created_at`,
    [jobIds],
  )

describe('casework queues a text to the colleague on call for an urgent job', () => {
  it('on a Saturday, an urgent heating repair texts Sophie, who is on call for Property Management Berlin', () =>
    rolledBack(root, async (pg) => {
      const outcome = await createCasework({ pg, model: scriptedModel }).handle(said(ANNA, 'The heating is off and my little son is freezing.', '2026-11-28T10:20:00+01:00'))
      expect(await alertsFor(pg, outcome.changed.jobs)).toEqual([{ channel: 'sms', to_address: '+491713920053', to_person_id: SOPHIE, status: 'pending' }])
    }))

  it('queues the alert once per job, however often it is asked', () =>
    rolledBack(root, async (pg) => {
      const outcome = await createCasework({ pg, model: scriptedModel }).handle(said(ANNA, 'The heating is off and my little son is freezing.', '2026-11-28T10:20:00+01:00'))
      const again = await pg.transaction((tx) => queueUrgentJobAlert(tx, outcome.changed.jobs[0], new Date('2026-11-28T10:21:00+01:00')))
      expect({ again, alerts: (await alertsFor(pg, outcome.changed.jobs)).length }).toEqual({ again: { queued: false, reason: 'already_queued' }, alerts: 1 })
    }))

  it('a job that is not urgent queues nothing', () =>
    rolledBack(root, async (pg) => {
      // Daniel, not Anna: Anna already wrote on the booking channel that her son is two, which makes her heating urgent.
      // Without workflows: the heating workflow would walk Daniel through the reset first, before any job.
      const outcome = await createCasework({ pg, model: scriptedModel, workflows: 'off' }).handle(said(DANIEL, 'The heating is off.', '2026-11-28T10:20:00+01:00'))
      expect({ jobs: outcome.changed.jobs.length, alerts: await alertsFor(pg, outcome.changed.jobs) }).toEqual({ jobs: 1, alerts: [] })
    }))

  it('while the office is open (Monday 10:00) the team sees it on its board, and nobody is texted', () =>
    rolledBack(root, async (pg) => {
      const outcome = await createCasework({ pg, model: scriptedModel }).handle(said(ANNA, 'The heating is off and my little son is freezing.', '2026-11-30T10:00:00+01:00'))
      expect({ jobs: outcome.changed.jobs.length, alerts: await alertsFor(pg, outcome.changed.jobs) }).toEqual({ jobs: 1, alerts: [] })
    }))
})

/** Only this test's rows are pending: rows other runs left behind are set aside inside the rolled-back transaction. */
async function queue(pg: Pg, rows: { channel: 'sms' | 'email'; to: string; key: string }[]) {
  await query(pg, `update notifications set status = 'failed' where status = 'pending'`)
  for (const r of rows) {
    await query(pg, `insert into notifications (channel, to_address, subject, body, dedupe_key) values ($1, $2, $3, $4, $5)`, [
      r.channel, r.to, r.channel === 'email' ? 'Urgent job' : null, `body for ${r.key}`, `test:${r.key}:${Date.now()}`,
    ])
  }
}
const states = (pg: Pg) =>
  query<{ to_address: string; status: string; attempts: number; last_error: string | null; sent: boolean }>(
    pg,
    `select to_address, status::text, attempts, last_error, sent_at is not null as sent from notifications where dedupe_key like 'test:%' order by to_address`,
  )

describe('the dispatch worker', () => {
  it('sends pending SMS and email once each and marks them sent', () =>
    rolledBack(root, async (pg) => {
      await queue(pg, [{ channel: 'sms', to: '+491701111111', key: 'a' }, { channel: 'email', to: 'sophie.wendt@arbio.example', key: 'b' }])
      const outbox = fakeOutbox()
      const dispatcher = createDispatcher({ pg, sms: outbox.sms, email: outbox.email, clock: fixedClock(new Date()) })
      const first = await dispatcher.runOnce()
      const again = await dispatcher.runOnce()
      expect({ first, again, sent: outbox.sent.map((s) => `${s.channel} ${s.to}`), rows: await states(pg) }).toEqual({
        first: { sent: 2, retrying: 0, failed: 0 },
        again: { sent: 0, retrying: 0, failed: 0 },
        sent: ['sms +491701111111', 'email sophie.wendt@arbio.example'],
        rows: [
          { to_address: '+491701111111', status: 'sent', attempts: 1, last_error: null, sent: true },
          { to_address: 'sophie.wendt@arbio.example', status: 'sent', attempts: 1, last_error: null, sent: true },
        ],
      })
    }))

  it('DEMO_SMS_TO sends every SMS to our own phone, saying whom it was for', () =>
    rolledBack(root, async (pg) => {
      await queue(pg, [{ channel: 'sms', to: '+491701111111', key: 'a' }])
      const outbox = fakeOutbox()
      await createDispatcher({ pg, sms: outbox.sms, email: outbox.email, clock: fixedClock(new Date()), demoSmsTo: '+491709999999' }).runOnce()
      expect(outbox.sent).toEqual([{ channel: 'sms', to: '+491709999999', text: expect.stringMatching(/^\(for \+491701111111\) body for a$/) }])
    }))

  it('a failed send is retried after a wait, keeps its error, and fails for good after the last attempt', () =>
    rolledBack(root, async (pg) => {
      await queue(pg, [{ channel: 'sms', to: '+491701111111', key: 'a' }])
      const outbox = fakeOutbox()
      const clock = fixedClock(new Date(Date.now() + 1000))
      const dispatcher = createDispatcher({ pg, sms: outbox.sms, email: outbox.email, clock })
      outbox.failNext(MAX_ATTEMPTS, 'vonage status 4: bad credentials')

      const runs = [await dispatcher.runOnce()]
      runs.push(await dispatcher.runOnce()) // too early: waits 30 s
      for (let i = 1; i < MAX_ATTEMPTS; i++) {
        clock.advance(24 * 3_600_000) // well past any wait
        runs.push(await dispatcher.runOnce())
      }
      expect({ runs, rows: await states(pg), sent: outbox.sent }).toEqual({
        runs: [
          { sent: 0, retrying: 1, failed: 0 },
          { sent: 0, retrying: 0, failed: 0 },
          { sent: 0, retrying: 1, failed: 0 },
          { sent: 0, retrying: 1, failed: 0 },
          { sent: 0, retrying: 1, failed: 0 },
          { sent: 0, retrying: 0, failed: 1 },
        ],
        rows: [{ to_address: '+491701111111', status: 'failed', attempts: MAX_ATTEMPTS, last_error: 'vonage status 4: bad credentials', sent: false }],
        sent: [],
      })
    }))

  it('a send that fails once goes out on the next try', () =>
    rolledBack(root, async (pg) => {
      await queue(pg, [{ channel: 'sms', to: '+491701111111', key: 'a' }])
      const outbox = fakeOutbox()
      const clock = fixedClock(new Date(Date.now() + 1000))
      const dispatcher = createDispatcher({ pg, sms: outbox.sms, email: outbox.email, clock })
      outbox.failNext(1, 'timeout')
      await dispatcher.runOnce()
      clock.advance(31_000)
      await dispatcher.runOnce()
      expect(await states(pg)).toEqual([{ to_address: '+491701111111', status: 'sent', attempts: 2, last_error: null, sent: true }])
    }))

  it('a send whose result cannot be recorded is not sent again at once, only after its retry wait', () =>
    rolledBack(root, async (pg) => {
      await queue(pg, [{ channel: 'sms', to: '+491701111111', key: 'a' }])
      // Transactions of one run: 1 read the queue, 2 claim, 3 record the result. The third fails.
      let n = 0
      const flaky: Pg = { transaction: (fn) => (++n === 3 ? Promise.reject(new Error('connection lost')) : pg.transaction(fn)), end: async () => {} }
      const outbox = fakeOutbox()
      const errors: unknown[] = []
      const clock = fixedClock(new Date(Date.now() + 1000))
      const dispatcher = createDispatcher({ pg: flaky, sms: outbox.sms, email: outbox.email, clock, onError: (e) => errors.push(e) })
      await dispatcher.runOnce()
      await dispatcher.runOnce()
      const early = outbox.sent.length
      clock.advance(31_000)
      await dispatcher.runOnce()
      expect({ early, late: outbox.sent.length, errors: errors.length, rows: await states(pg) }).toEqual({
        early: 1,
        late: 2,
        errors: 1,
        rows: [{ to_address: '+491701111111', status: 'sent', attempts: 2, last_error: null, sent: true }],
      })
    }))

  it('a send that hangs times out and is retried later, and the run goes on', () =>
    rolledBack(root, async (pg) => {
      await queue(pg, [{ channel: 'sms', to: '+491701111111', key: 'a' }])
      const hanging = { name: 'hanging', send: () => new Promise<void>(() => {}) }
      const run = await createDispatcher({ pg, sms: hanging, email: fakeOutbox().email, clock: fixedClock(new Date(Date.now() + 1000)), sendTimeoutMs: 20 }).runOnce()
      expect({ run, rows: await states(pg) }).toEqual({
        run: { sent: 0, retrying: 1, failed: 0 },
        rows: [{ to_address: '+491701111111', status: 'pending', attempts: 1, last_error: 'send timed out after 0.02 seconds', sent: false }],
      })
    }))
})
