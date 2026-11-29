import { afterAll, describe, expect, it } from 'vitest'
import type { Actor } from '../../../domain/events/index.ts'
import { scriptedModel } from '../../agent/index.ts'
import { createPg, type Pg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createCasework } from '../index.ts'
import { ANNA, CAMILLE, DANIEL, event, guestExperience, management, PRIYA, query, said } from './fixtures.ts'

// Package 20: Priya (Guest Experience) hands FinOps Anna's refund, Nadia
// (FinOps) marks it paid. Against the local database, rolled back.

const root = createPg()
afterAll(() => root.end())

const NADIA = 'b70a98b6b1274b9dba32e5ec'
const finops: Actor = { kind: 'colleague', personId: NADIA, teamId: 'b21db76907404416e650f22c', role: 'finops' }
const at = (time: string, day = '28') => `2026-11-${day}T${time}:00+01:00`

const refund = (extra: Record<string, unknown> = {}) => ({
  type: 'money.requested',
  item: { kind: 'refund', reservationId: ANNA, amountEur: 236, reason: '2 nights, heating off', ...extra },
})

async function annasCase(pg: Pg) {
  const casework = createCasework({ pg, model: scriptedModel })
  const first = await casework.handle(said(ANNA, 'The heating is off again, our son is cold.', at('10:20')))
  return { casework, caseId: first.changed.cases[0], jobId: first.changed.jobs[0] }
}

const item = async (pg: Pg, id: string) =>
  (
    await query(
      pg,
      `select kind::text, status::text, reservation_resource_id, amount_eur::float as amount, reason, case_id, job_id,
              requested_by_id, done_by_id, done_note, done_at is not null as done
       from money_items where id = $1`,
      [id],
    )
  )[0]

/**
 * The item this test created last: the number it just took from the sequence. Not the
 * highest id in the table, which the admin mock's fixed ids (M-9001..) would win.
 */
const lastItemId = async (pg: Pg) => (await query<{ id: string }>(pg, `select 'M-' || currval('money_number_seq') as id`))[0]?.id
const timeline = (pg: Pg, caseId: string) =>
  query<{ kind: string; summary: string; visibility: string }>(
    pg,
    `select kind, summary, visibility::text from events where case_id = $1 and kind like 'money_%' order by id`,
    [caseId],
  )

describe('a refund for FinOps', () => {
  it('Priya hands it over on the case, and Nadia marks it paid once', () =>
    rolledBack(root, async (pg) => {
      const { casework, caseId } = await annasCase(pg)
      const asked = await casework.handle(event(guestExperience(), refund({ caseId }), at('12:00', '29')))
      expect({ refused: asked.refused, cases: asked.changed.cases, replies: asked.replies }).toEqual({ refused: undefined, cases: [caseId], replies: [] })
      const id = await lastItemId(pg)
      expect(await item(pg, id)).toEqual({
        kind: 'refund',
        status: 'open',
        reservation_resource_id: ANNA,
        amount: 236,
        reason: '2 nights, heating off',
        case_id: caseId,
        job_id: null,
        requested_by_id: PRIYA,
        done_by_id: null,
        done_note: null,
        done: false,
      })

      const done = await casework.handle(event(finops, { type: 'money.done', itemId: id, note: 'Bank transfer' }, at('09:10', '30')))
      expect({ refused: done.refused, cases: done.changed.cases, replies: done.replies }).toEqual({ refused: undefined, cases: [caseId], replies: [] })
      expect(await item(pg, id)).toMatchObject({ status: 'done', done_by_id: NADIA, done_note: 'Bank transfer', done: true })
      expect(await timeline(pg, caseId)).toEqual([
        { kind: 'money_requested', summary: 'Refund of 236 € handed to FinOps: 2 nights, heating off', visibility: 'internal' },
        { kind: 'money_done', summary: 'FinOps paid the refund of 236 €', visibility: 'internal' },
      ])

      const again = await casework.handle(event(finops, { type: 'money.done', itemId: id }, at('09:11', '30')))
      expect(again.refused?.code).toBe('conflict')
    }))

  it('a refund for a job is handed over once', () =>
    rolledBack(root, async (pg) => {
      const { casework, caseId, jobId } = await annasCase(pg)
      const first = await casework.handle(event(guestExperience(), refund({ caseId, jobId }), at('12:00')))
      const second = await casework.handle(event(guestExperience(), refund({ caseId, jobId }), at('12:01')))
      expect([first.refused?.code, second.refused?.code]).toEqual([undefined, 'conflict'])
      expect(await query(pg, `select count(*)::int as n from money_items where job_id = $1`, [jobId])).toEqual([{ n: 1 }])
    }))

  it.each([
    ['a case of another guest', async (caseId: string) => refund({ caseId, reservationId: CAMILLE }), 'not_allowed'],
    ['a case that does not exist', async () => refund({ caseId: 'C-1' }), 'not_found'],
    ['a job that does not exist', async () => refund({ jobId: 'J-1' }), 'not_found'],
    ['a reservation that does not exist', async () => refund({ reservationId: 'rsv-000000000000' }), 'not_found'],
    ['more than the guest paid', async (caseId: string) => refund({ caseId, amountEur: 100_000 }), 'not_allowed'],
  ])('is refused for %s, and nothing reaches FinOps', (_, body, code) =>
    rolledBack(root, async (pg) => {
      const { casework, caseId } = await annasCase(pg)
      const before = await query(pg, `select count(*)::int as n from money_items`)
      const outcome = await casework.handle(event(guestExperience(), await body(caseId), at('12:00')))
      expect({ code: outcome.refused?.code, items: await query(pg, `select count(*)::int as n from money_items`) }).toEqual({ code, items: before })
    }))

  it('a second refund may not take the total above what the guest paid', () =>
    rolledBack(root, async (pg) => {
      const { casework, caseId } = await annasCase(pg)
      const [{ paid }] = await query<{ paid: number }>(pg, `select (doc ->> 'totalPaid')::float as paid from reservations where resource_id = $1`, [ANNA])
      const first = await casework.handle(event(guestExperience(), refund({ caseId, amountEur: paid - 10 }), at('12:00')))
      const second = await casework.handle(event(guestExperience(), refund({ caseId, amountEur: 20 }), at('12:01')))
      const third = await casework.handle(event(guestExperience(), refund({ caseId, amountEur: 10 }), at('12:02')))
      expect([first.refused?.code, second.refused?.code, third.refused?.code]).toEqual([undefined, 'not_allowed', undefined])
    }))

  it('a refund names a job only if the job is about that stay', () =>
    rolledBack(root, async (pg) => {
      const { casework, jobId } = await annasCase(pg)
      const outcome = await casework.handle(event(guestExperience(), refund({ reservationId: CAMILLE, jobId }), at('12:00')))
      expect(outcome.refused?.code).toBe('not_allowed')
    }))

  it('Property Management may hand over a deposit claim, but not a refund', () =>
    rolledBack(root, async (pg) => {
      const casework = createCasework({ pg, model: scriptedModel })
      const claim = { kind: 'deposit_claim', reservationId: ANNA, amountEur: 120, reason: 'Wine stain on the sofa', photoPaths: ['cleaning/sofa.jpg'] }
      const claimed = await casework.handle(event(management(), { type: 'money.requested', item: claim }, at('12:00')))
      const refunded = await casework.handle(event(management(), refund(), at('12:01')))
      expect([claimed.refused?.code, refunded.refused?.code]).toEqual([undefined, 'not_allowed'])
      expect(await query(pg, `select kind::text, photo_paths from money_items where id = $1`, [await lastItemId(pg)])).toEqual([
        { kind: 'deposit_claim', photo_paths: ['cleaning/sofa.jpg'] },
      ])
    }))

  it('an unknown item cannot be marked done', () =>
    rolledBack(root, async (pg) => {
      const outcome = await createCasework({ pg, model: scriptedModel }).handle(event(finops, { type: 'money.done', itemId: 'M-1' }, at('09:00', '30')))
      expect(outcome.refused?.code).toBe('not_found')
    }))
})

describe('payments follow the bookings', () => {
  it("Daniel's booking, not charged yet, is open on the desk until the booking system says paid", () =>
    rolledBack(root, async (pg) => {
      const open = await query(pg, `select kind::text, status::text, reason, due_on::text from money_items where source_key = $1`, [`payment:${DANIEL}`])
      expect(open).toEqual([{ kind: 'payment', status: 'open', reason: 'awaiting_charge', due_on: '2026-11-28' }])
      await query(pg, `update reservations set payment_state = 'paid' where resource_id = $1`, [DANIEL])
      expect(await query(pg, `select status::text, done_by_id from money_items where source_key = $1`, [`payment:${DANIEL}`])).toEqual([
        { status: 'done', done_by_id: null },
      ])
    }))

  it('a booking billed to a company is an invoice', () =>
    rolledBack(root, async (pg) => {
      expect(await query(pg, `select company from money_items where kind = 'invoice' and source_key = 'invoice:rsv-42e3c5922f83'`)).toEqual([
        { company: 'Fennwick & Doyle Consulting Ltd (invoice)' },
      ])
    }))
})
