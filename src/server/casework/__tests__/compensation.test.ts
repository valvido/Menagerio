import { afterAll, describe, expect, it } from 'vitest'
import { scriptedModel, type AgentModel } from '../../agent/index.ts'
import { createPg, type Pg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createCasework, type Casework } from '../index.ts'
import { admin, ANNA, AYLIN, event, guestExperience, PRIYA, query, said } from './fixtures.ts'

// Package 18: Priya (Guest Experience) decides Anna's compensation after the
// heating fix in S01; Anna gets it in the chat and on her request, and the
// refund reaches FinOps. Against the local database, rolled back.

const root = createPg()
afterAll(() => root.end())

const at = (time: string, day = '28') => `2026-11-${day}T${time}:00+01:00`
const SATURDAY = '28'
const MONDAY = '30'

const ASK = {
  reason: 'after_fix',
  asks: 'Money back for the cold nights',
  problem: 'No heat',
  coreFunction: true,
  nightsAffected: 1,
}

/** The scripted agent, which also hands a request for money back to Guest Experience. */
const agentAsking: AgentModel = {
  name: 'asks for compensation',
  decide: async (context, tools, options) =>
    context.trigger.kind === 'guest_message' && /money back/i.test(context.trigger.text)
      ? [{ name: 'askForCompensation', args: ASK }]
      : scriptedModel.decide(context, tools, options),
}

async function annasRequest(pg: Pg) {
  const casework = createCasework({ pg, model: agentAsking })
  const first = await casework.handle(said(ANNA, 'The heating is off again, our son is cold.', at('10:20')))
  const caseId = first.changed.cases[0]
  await casework.handle(said(ANNA, 'Cold until Monday? We want money back for the cold nights.', at('17:10')))
  const [request] = await query<{ id: string; status: string }>(pg, `select id::text, status::text from compensation_requests where case_id = $1`, [caseId])
  return { casework, caseId, requestId: request?.id }
}

const decide = (casework: Casework, actor: ReturnType<typeof admin>, requestId: string, optionId: string, time = at('18:00')) =>
  casework.handle(event(actor, { type: 'compensation.decided', requestId, optionId, message: 'Hi Anna, I am sorry about the cold night. We refund it in full.' }, time))

const fixed = (pg: Pg, caseId: string) => query(pg, `update cases set status = 'resolved', resolved_at = $2 where id = $1`, [caseId, at('17:30')])

describe('the Guest Experience desk', () => {
  it('S01: the agent hands Anna to Guest Experience; after the fix Priya refunds the cold night, Anna is told and FinOps gets it', () =>
    rolledBack(root, async (pg) => {
      const { casework, caseId, requestId } = await annasRequest(pg)
      expect(await query(pg, `select status::text, reason::text, asked_by_kind::text, nights_affected from compensation_requests where id = $1`, [requestId])).toEqual([
        { status: 'waiting', reason: 'after_fix', asked_by_kind: 'agent', nights_affected: 1 },
      ])

      // Fix first, compensate second.
      expect((await decide(casework, guestExperience(), requestId, 'nights')).refused?.code).toBe('conflict')

      await fixed(pg, caseId)
      const decided = await decide(casework, guestExperience(), requestId, 'nights', at('18:10'))
      expect({ refused: decided.refused, cases: decided.changed.cases }).toEqual({ refused: undefined, cases: [caseId] })

      const [request] = await query<{ money_item_id: string }>(
        pg,
        `select status::text, option_id, kind::text, amount_eur::float as amount, decided_by_id, money_item_id from compensation_requests where id = $1`,
        [requestId],
      )
      expect(request).toEqual({ status: 'decided', option_id: 'nights', kind: 'refund', amount: 118, decided_by_id: PRIYA, money_item_id: expect.stringMatching(/^M-/) })
      expect(await query(pg, `select kind::text, status::text, amount_eur::float as amount, case_id, requested_by_id from money_items where id = $1`, [request.money_item_id])).toEqual([
        { kind: 'refund', status: 'open', amount: 118, case_id: caseId, requested_by_id: PRIYA },
      ])
      // Anna: the message in her chat, and the decision on her request.
      expect(await query(pg, `select author_kind::text, author_name, body from messages where case_id = $1 and author_kind = 'colleague' and visibility = 'guest'`, [caseId])).toEqual([
        { author_kind: 'colleague', author_name: 'Priya', body: 'Hi Anna, I am sorry about the cold night. We refund it in full.' },
      ])
      const guestLines = await query<{ guest_line: string }>(pg, `select guest_line from events where case_id = $1 and visibility = 'guest' and kind like 'compensation_%' order by id`, [caseId])
      expect(guestLines.map((e) => e.guest_line)).toEqual([expect.stringMatching(/Guest Experience/), expect.stringMatching(/118 €/)])

      // Decided once.
      expect((await decide(casework, guestExperience(), requestId, 'voucher', at('18:20'))).refused?.code).toBe('conflict')
    }))

  it('asking again while a request waits changes nothing', () =>
    rolledBack(root, async (pg) => {
      const { casework, caseId } = await annasRequest(pg)
      const again = await casework.handle(event(admin(), { type: 'compensation.asked', caseId, ask: ASK }, at('17:20')))
      expect(again.refused?.code).toBe('conflict')
      expect(await query(pg, `select count(*)::int as n from compensation_requests where case_id = $1`, [caseId])).toEqual([{ n: 1 }])
    }))

  it('an amount above Guest Experience limits is refused, and nothing reaches FinOps', () =>
    rolledBack(root, async (pg) => {
      const casework = createCasework({ pg, model: scriptedModel })
      const first = await casework.handle(said(ANNA, 'The heating is off again, our son is cold.', at('10:20')))
      const caseId = first.changed.cases[0]
      const asked = await casework.handle(event(admin(), { type: 'compensation.asked', caseId, ask: { ...ASK, reason: 'asks_back', askedPercent: 80, asks: '80% back' } }, at('11:00')))
      expect(asked.refused).toBeUndefined()
      const [{ id }] = await query<{ id: string }>(pg, `select id::text from compensation_requests where case_id = $1`, [caseId])
      const before = await query(pg, `select count(*)::int as n from money_items`)
      const outcome = await decide(casework, guestExperience(), id, 'asked')
      expect({ code: outcome.refused?.code, items: await query(pg, `select count(*)::int as n from money_items`) }).toEqual({ code: 'not_allowed', items: before })
    }))

  it.each([
    ['at the weekend, within its limits, Guest Communication decides', SATURDAY, 'voucher', undefined],
    ['at the weekend, above its limits, Guest Communication may not', SATURDAY, 'asked', 'not_allowed'],
    ['on a weekday Guest Communication leaves it to Guest Experience', MONDAY, 'voucher', 'not_allowed'],
  ])('%s', (_, day, optionId, code) =>
    rolledBack(root, async (pg) => {
      const casework = createCasework({ pg, model: scriptedModel })
      const first = await casework.handle(said(ANNA, 'The heating is off again, our son is cold.', at('10:20')))
      const caseId = first.changed.cases[0]
      // Anna paid 699.25 €: 40% (279.70 €) is above Guest Communication's limits, a voucher of one night (118 €) within them.
      await casework.handle(event(admin(), { type: 'compensation.asked', caseId, ask: { ...ASK, reason: 'asks_back', askedPercent: 40, asks: '40% back' } }, at('11:00')))
      const [{ id }] = await query<{ id: string }>(pg, `select id::text from compensation_requests where case_id = $1`, [caseId])
      const outcome = await decide(casework, admin(), id, optionId, at('12:00', day))
      expect(outcome.refused?.code).toBe(code)
      if (!code) {
        // A voucher is credit for a next stay: nothing for FinOps.
        expect(await query(pg, `select kind::text, money_item_id, decided_by_id from compensation_requests where id = $1`, [id])).toEqual([{ kind: 'voucher', money_item_id: null, decided_by_id: AYLIN }])
      }
    }))
})
