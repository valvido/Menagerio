import { afterAll, describe, expect, it } from 'vitest'
import { scriptedModel, type AgentModel, type ToolCall } from '../../agent/index.ts'
import { createPg, type Pg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createCasework } from '../index.ts'
import { ANNA, CAMILLE, event, JONAS, KOWALCZYK, management, query, said } from './fixtures.ts'

// An outside company answers about a job (S01, 11:40: Haustechnik Kowalczyk
// can come today at 16:00 with the weekend surcharge, or Monday at 08:00).
// Against the local database, rolled back.

const root = createPg()
afterAll(() => root.end())

const at = (time: string) => `2026-11-28T${time}:00+01:00`
const call = (name: string, args: Record<string, unknown> = {}): ToolCall => ({ name, args })
const proposing = (...calls: ToolCall[]): AgentModel => ({ name: 'fixed', decide: async () => calls })
const OFFER = 'We can come today at 16:00 with the weekend surcharge (180 EUR call out plus hours), or Monday at 08:00 at the normal rate.'

/** Anna's repair job as a model might open it: dispatched to the heating technician, but with no options to decide on. */
const opensRepairWithoutOptions = proposing(
  call('openCase', { title: 'No heating in Lindenhof Loft 31', guestTitle: 'Heating', urgency: 'urgent' }),
  call('openJob', { kind: 'repair', title: 'Heating technician for Lindenhof Loft 31', scope: 'unit', team: 'property_management', urgency: 'urgent', dispatchedToId: KOWALCZYK }),
  call('reply', { text: 'We are booking a heating technician.' }),
)

const technicianCalls = (jobId: string, caseId: string, time = '11:40', text = OFFER) =>
  event({ kind: 'partner', personId: KOWALCZYK }, { type: 'partner.reported', jobId, caseId, from: 'Haustechnik Kowalczyk', channel: 'phone', text }, at(time))

const jobRow = async (pg: Pg, jobId: string) =>
  (
    await query<{ status: string; waiting_for: string | null; options: { id: string; when: string }[] | null; booked_for: Date | null }>(
      pg,
      `select status, waiting_for, decision_options as options, booked_for from jobs where id = $1`,
      [jobId],
    )
  )[0]

describe('an outside company offers times for a job', () => {
  it("the technician's two times become a decision for Property Management, and choosing one books it", () =>
    rolledBack(root, async (pg) => {
      const first = await createCasework({ pg, model: opensRepairWithoutOptions }).handle(said(ANNA, 'The heating is off again.', at('10:20')))
      const [caseId, jobId] = [first.changed.cases[0], first.changed.jobs[0]]
      const casework = createCasework({ pg, model: scriptedModel })

      await casework.handle(technicianCalls(jobId, caseId))
      const offered = await jobRow(pg, jobId)
      expect({ status: offered.status, waiting_for: offered.waiting_for, options: offered.options?.map((o) => [o.id, new Date(o.when).toISOString()]) }).toEqual({
        status: 'waiting',
        waiting_for: 'decision',
        options: [
          ['today', new Date(at('16:00')).toISOString()],
          ['monday', new Date('2026-11-30T08:00:00+01:00').toISOString()],
        ],
      })

      const chosen = await casework.handle(event(management(JONAS), { type: 'job.changed', jobId, change: { kind: 'choose', optionId: 'today' } }, at('11:50')))
      expect(chosen.replies.map((r) => r.text)).toEqual(['A technician comes today at 16:00.'])
    }))

  it('a call about a job Property Management already decided changes nothing', () =>
    rolledBack(root, async (pg) => {
      const casework = createCasework({ pg, model: scriptedModel })
      const first = await casework.handle(said(ANNA, 'The heating is off again, our son is cold.', at('10:20')))
      const [caseId, jobId] = [first.changed.cases[0], first.changed.jobs[0]]
      await casework.handle(event(management(JONAS), { type: 'job.changed', jobId, change: { kind: 'choose', optionId: 'today' } }, at('11:20')))

      await createCasework({ pg, model: proposing(call('offerDecision', { jobId, options: [{ id: 'monday', label: 'Monday 08:00' }] })) }).handle(
        technicianCalls(jobId, caseId),
      )
      expect(await jobRow(pg, jobId)).toMatchObject({ status: 'in_progress', waiting_for: null, booked_for: new Date(at('16:00')) })
    }))

  it("the agent cannot put another guest's job up for decision", () =>
    rolledBack(root, async (pg) => {
      const anna = await createCasework({ pg, model: opensRepairWithoutOptions }).handle(said(ANNA, 'The heating is off again.', at('10:20')))
      const camille = await createCasework({ pg, model: proposing(call('openCase', { title: 'Noise', guestTitle: 'Noise', urgency: 'low' })) }).handle(
        said(CAMILLE, 'The neighbours are loud.', at('10:30')),
      )
      const annasJob = anna.changed.jobs[0]
      const camillesCase = camille.changed.cases[0]

      await createCasework({ pg, model: proposing(call('offerDecision', { jobId: annasJob, options: [{ id: 'monday', label: 'Monday 08:00' }] })) }).handle(
        technicianCalls(annasJob, camillesCase),
      )
      expect(await jobRow(pg, annasJob)).toMatchObject({ status: 'to_do', options: null })
    }))

  it("the agent cannot pass the technician's words to the guest: a reply on a partner's report is only a suggestion", () =>
    rolledBack(root, async (pg) => {
      const first = await createCasework({ pg, model: opensRepairWithoutOptions }).handle(said(ANNA, 'The heating is off again.', at('10:20')))
      const [caseId, jobId] = [first.changed.cases[0], first.changed.jobs[0]]
      const outcome = await createCasework({ pg, model: proposing(call('reply', { text: 'He can come today for 180 EUR plus hours.' })) }).handle(
        technicianCalls(jobId, caseId),
      )
      const guestMessages = await query(pg, `select body from messages where case_id = $1 and visibility = 'guest' and body like '%180 EUR%'`, [caseId])
      expect({ replies: outcome.replies, guestMessages }).toEqual({ replies: [], guestMessages: [] })
    }))
})
