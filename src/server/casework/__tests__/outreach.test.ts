import { afterAll, describe, expect, it } from 'vitest'
import { scriptedModel, type AgentModel, type ToolCall } from '../../agent/index.ts'
import { createPg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createCasework } from '../index.ts'
import { ANNA, KOWALCZYK, PAST_GUEST, query, said } from './fixtures.ts'

// Package 31: the agent stands in for Guest Communication. Outside parties
// hear by (mock) email, it books technicians, sends the wifi details and gives
// compensation within Guest Communication's limits. Against the local
// database, rolled back.

const root = createPg()
afterAll(() => root.end())

const at = (time: string) => `2026-11-28T${time}:00+01:00`
const CLEAN_CREW = 'dispo@cleancrew.example'

/** An agent that makes the calls a test names for a message, and otherwise acts as the scripted one. */
const agentDoing = (calls: Record<string, ToolCall[]>): AgentModel => ({
  name: 'test agent',
  decide: async (context, tools, options) => {
    const text = context.trigger.kind === 'guest_message' ? context.trigger.text : ''
    const found = Object.entries(calls).find(([marker]) => text.includes(marker))
    return found ? found[1] : scriptedModel.decide(context, tools, options)
  },
})

const openCase = { name: 'openCase', args: { title: 'Request', guestTitle: 'Your request', urgency: 'medium' } }
const emailsOf = (pg: Parameters<typeof query>[0], caseId: string) =>
  query<{ to_address: string; subject: string; job_id: string | null }>(pg, `select to_address, subject, job_id from notifications where case_id = $1 and channel = 'email' order by created_at, subject`, [caseId])
const timelineEmails = (pg: Parameters<typeof query>[0], caseId: string) =>
  query<{ summary: string }>(pg, `select summary from events where case_id = $1 and kind = 'email_sent' order by id`, [caseId])

describe('emails to the people around a case', () => {
  it('a job for the cleaning partner is emailed to them, and the email is on the case timeline', () =>
    rolledBack(root, async (pg) => {
      const casework = createCasework({
        pg,
        model: agentDoing({
          towels: [openCase, { name: 'openJob', args: { kind: 'bring_item', title: 'Bring 2 towels', scope: 'reservation', team: 'cleaning_partner', urgency: 'medium' } }],
        }),
      })
      const caseId = (await casework.handle(said(ANNA, 'Could we have two more towels please?', at('10:20')))).changed.cases[0]
      const [email] = await emailsOf(pg, caseId)
      expect({ email, timeline: await timelineEmails(pg, caseId) }).toEqual({
        email: { to_address: CLEAN_CREW, subject: expect.stringMatching(/Bring 2 towels/), job_id: expect.stringMatching(/^J-/) },
        timeline: [{ summary: expect.stringMatching(/^Email to CleanCrew Berlin:/) }],
      })
    }))

  it('the agent never emails an owner: Property Management talks to owners', () =>
    rolledBack(root, async (pg) => {
      const [owner] = await query<{ id: string }>(pg, `select id from people where type = 'Owner' and name = 'Lindenhof Grundbesitz GmbH'`)
      const casework = createCasework({
        pg,
        model: agentDoing({ boiler: [openCase, { name: 'sendEmail', args: { to: owner.id, subject: 'Boiler', body: 'The boiler is broken again.' } }] }),
      })
      const caseId = (await casework.handle(said(ANNA, 'The boiler shows F.28 again.', at('10:20')))).changed.cases[0]
      expect({
        emails: await emailsOf(pg, caseId),
        refused: await query(pg, `select summary from events where case_id = $1 and kind = 'agent_tool_refused'`, [caseId]),
      }).toEqual({ emails: [], refused: [{ summary: expect.stringMatching(/owners talk only to Property Management/) }] })
    }))

  it('an email to a back-office team reaches its manager', () =>
    rolledBack(root, async (pg) => {
      const casework = createCasework({
        pg,
        model: agentDoing({ heads: [openCase, { name: 'sendEmail', args: { to: 'property_management', subject: 'Heads up', body: 'Third heating failure this month.' } }] }),
      })
      const caseId = (await casework.handle(said(ANNA, 'heads up: cold again', at('10:20')))).changed.cases[0]
      expect((await emailsOf(pg, caseId)).map((e) => e.to_address)).toEqual(['jonas.albrecht@arbio.example'])
    }))
})

describe('booking a technician', () => {
  it('S01: a repair job opened and booked in one decision goes to the heating company by email, and Anna hears a company is asked', () =>
    rolledBack(root, async (pg) => {
      const casework = createCasework({
        pg,
        model: agentDoing({
          'F.28': [
            openCase,
            { name: 'openJob', args: { kind: 'repair', title: 'Boiler F.28 in Loft 31', scope: 'unit', team: 'property_management', urgency: 'urgent' } },
            { name: 'bookTechnician', args: { trade: 'heating_plumbing' } },
          ],
        }),
      })
      const caseId = (await casework.handle(said(ANNA, 'The boiler shows F.28 again, the reset did not help.', at('10:20')))).changed.cases[0]
      const [job] = await query<{ id: string; dispatched_to_id: string; status: string }>(
        pg,
        `select j.id, j.dispatched_to_id, j.status::text from jobs j join case_jobs cj on cj.job_id = j.id where cj.case_id = $1`,
        [caseId],
      )
      expect({
        job: { dispatched: job.dispatched_to_id, status: job.status },
        emails: (await emailsOf(pg, caseId)).map((e) => [e.to_address, e.job_id]),
        guest: await query(pg, `select guest_line from events where case_id = $1 and visibility = 'guest' and kind = 'job_dispatched'`, [caseId]),
      }).toEqual({
        job: { dispatched: KOWALCZYK, status: 'in_progress' },
        emails: [[expect.stringMatching(/kowalczyk/), job.id]],
        guest: [{ guest_line: expect.not.stringMatching(/Kowalczyk/) }],
      })
    }))

  it('a trade the city has no company for is refused, and the job stays unbooked', () =>
    rolledBack(root, async (pg) => {
      const casework = createCasework({
        pg,
        model: agentDoing({
          bugs: [openCase, { name: 'openJob', args: { kind: 'check', title: 'Pests', scope: 'unit', team: 'property_management', urgency: 'high' } }, { name: 'bookTechnician', args: { trade: 'pest_control' } }],
        }),
      })
      const caseId = (await casework.handle(said(ANNA, 'There are bugs in the bed.', at('10:20')))).changed.cases[0]
      expect({
        dispatched: await query(pg, `select j.dispatched_to_id from jobs j join case_jobs cj on cj.job_id = j.id where cj.case_id = $1`, [caseId]),
        refused: await query(pg, `select summary from events where case_id = $1 and kind = 'agent_tool_refused'`, [caseId]),
      }).toEqual({ dispatched: [{ dispatched_to_id: null }], refused: [{ summary: expect.stringMatching(/no pest control company in Berlin/) }] })
    }))
})

describe('the wifi details', () => {
  const wifiAgent = agentDoing({ wifi: [{ name: 'giveWifiDetails', args: {} }] })

  it('the guest gets the network and password from code, during the stay', () =>
    rolledBack(root, async (pg) => {
      const caseId = (await createCasework({ pg, model: wifiAgent }).handle(said(ANNA, 'What is the wifi password?', at('10:20')))).changed.cases[0]
      expect(await query(pg, `select body from messages where case_id = $1 and author_kind = 'agent'`, [caseId])).toEqual([
        { body: expect.stringMatching(/"Lindenhof-31".*password \S+/) },
      ])
    }))

  it('a guest whose stay is over gets no password', () =>
    rolledBack(root, async (pg) => {
      await createCasework({ pg, model: wifiAgent }).handle(said(PAST_GUEST, 'What is the wifi password?', at('10:20')))
      expect(await query(pg, `select body from messages where reservation_resource_id = $1 and author_kind = 'agent' and body like '%password%'`, [PAST_GUEST])).toEqual([])
    }))
})

describe('compensation the agent gives', () => {
  const give = (asked: Record<string, unknown>) =>
    agentDoing({
      money: [
        openCase,
        { name: 'giveCompensation', args: { reason: 'asks_back', asks: 'Money back', problem: 'No heat', coreFunction: true, nightsAffected: 1, ...asked } },
      ],
    })

  it('within Guest Communication limits: decided at once, the guest is told the amount and FinOps gets the refund', () =>
    rolledBack(root, async (pg) => {
      const caseId = (await createCasework({ pg, model: give({}) }).handle(said(ANNA, 'We want money back for the cold night.', at('10:20')))).changed.cases[0]
      const [request] = await query<{ money_item_id: string }>(pg, `select status::text, option_id, kind::text, money_item_id from compensation_requests where case_id = $1`, [caseId])
      expect({
        request,
        refund: await query(pg, `select kind::text, status::text from money_items where id = $1`, [request.money_item_id]),
        told: (await query<{ body: string }>(pg, `select body from messages where case_id = $1 and author_kind = 'agent'`, [caseId])).some((m) => /refund/i.test(m.body)),
      }).toEqual({
        request: { status: 'decided', option_id: 'nights', kind: 'refund', money_item_id: expect.stringMatching(/^M-/) },
        refund: [{ kind: 'refund', status: 'open' }],
        told: true,
      })
    }))

  it('asking again on the same case gives nothing more', () =>
    rolledBack(root, async (pg) => {
      const casework = createCasework({ pg, model: give({}) })
      const caseId = (await casework.handle(said(ANNA, 'We want money back for the cold night.', at('10:20')))).changed.cases[0]
      await casework.handle(said(ANNA, 'And more money back please.', at('10:40')))
      expect(await query(pg, `select count(*)::int as n from compensation_requests where case_id = $1`, [caseId])).toEqual([{ n: 1 }])
    }))

  it('the guest asks more than the limits: Guest Experience decides, nothing is paid yet', () =>
    rolledBack(root, async (pg) => {
      const caseId = (await createCasework({ pg, model: give({ askedPercent: 60 }) }).handle(said(ANNA, 'We want money back, 60% of the stay.', at('10:20')))).changed.cases[0]
      expect(await query(pg, `select status::text, money_item_id from compensation_requests where case_id = $1`, [caseId])).toEqual([{ status: 'waiting', money_item_id: null }])
    }))

  it('fix first: a problem to compensate after its fix gets nothing while it is not fixed', () =>
    rolledBack(root, async (pg) => {
      const caseId = (await createCasework({ pg, model: give({ reason: 'after_fix' }) }).handle(said(ANNA, 'We want money back for the cold.', at('10:20')))).changed.cases[0]
      expect(await query(pg, `select id from compensation_requests where case_id = $1`, [caseId])).toEqual([])
    }))
})
