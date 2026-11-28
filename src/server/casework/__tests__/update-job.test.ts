import { afterAll, describe, expect, it } from 'vitest'
import { scriptedModel, type AgentModel, type ToolCall } from '../../agent/index.ts'
import { createPg, type Pg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createCasework } from '../index.ts'
import { admin, ANNA, CAMILLE, event, GUEST_EXPERIENCE, JONAS, management, query, said } from './fixtures.ts'

// The agent manages jobs (package 11): its updateJob tool, and timers that
// wake it about a job nobody took or one past its due time. Against the local
// database, rolled back.

const root = createPg()
afterAll(() => root.end())

const at = (time: string) => `2026-11-28T${time}:00+01:00`
const call = (name: string, args: Record<string, unknown> = {}): ToolCall => ({ name, args })
const proposing = (...calls: ToolCall[]): AgentModel => ({ name: 'fixed', decide: async () => calls })

/** Anna reports the wifi at 10:20: a case and a medium job for Property Management. */
async function wifiCase(pg: Pg) {
  const first = await createCasework({ pg, model: scriptedModel }).handle(said(ANNA, 'The wifi is not working.', at('10:20')))
  return { caseId: first.changed.cases[0], jobId: first.changed.jobs[0] }
}

/** The agent, woken by Anna's next message, proposes `calls`. */
const agentDoes = (pg: Pg, time: string, ...calls: ToolCall[]) =>
  createCasework({ pg, model: proposing(...calls) }).handle(said(ANNA, 'Any news?', at(time)))

const jobOf = async (pg: Pg, jobId: string) =>
  (
    await query<{ status: string; urgency: string; due_at: Date; handed_to_id: string; held_by_id: string | null; cancel_reason: string | null }>(
      pg,
      `select status::text, urgency::text, due_at, handed_to_id, held_by_id, cancel_reason from jobs where id = $1`,
      [jobId],
    )
  )[0]

const caseTimeline = (pg: Pg, caseId: string) =>
  query<{ kind: string; visibility: string }>(pg, `select kind, visibility::text from events where case_id = $1 order by occurred_at`, [caseId])

const statusOf = async (pg: Pg, caseId: string) => (await query<{ status: string }>(pg, `select status::text from cases where id = $1`, [caseId]))[0].status

describe('the agent updates a job serving its case', () => {
  it('cancelling records the reason on the job and the case timeline, and the case no longer waits for the job', () =>
    rolledBack(root, async (pg) => {
      const { caseId, jobId } = await wifiCase(pg)
      await agentDoes(pg, '10:30', call('updateJob', { jobId, change: 'cancel', reason: 'The guest checks out today and does not need the wifi' }))

      expect(await jobOf(pg, jobId)).toMatchObject({ status: 'cancelled', cancel_reason: 'The guest checks out today and does not need the wifi' })
      expect(await caseTimeline(pg, caseId)).toContainEqual({ kind: 'job_cancelled', visibility: 'internal' })
      expect(await statusOf(pg, caseId)).toBe('waiting_on_guest')
    }))

  it('the guest saying it works again closes the job the agent opened, and the case is resolved', () =>
    rolledBack(root, async (pg) => {
      const { caseId, jobId } = await wifiCase(pg)
      await createCasework({ pg, model: scriptedModel }).handle(said(ANNA, 'Thanks, it works again!', at('10:40')))

      expect({ job: (await jobOf(pg, jobId)).status, case: await statusOf(pg, caseId) }).toEqual({ job: 'done', case: 'resolved' })
    }))

  it('a job Jonas holds is not closed by the agent: he finishes it', () =>
    rolledBack(root, async (pg) => {
      const { jobId } = await wifiCase(pg)
      await createCasework({ pg, model: scriptedModel }).handle(event(management(JONAS), { type: 'job.changed', jobId, change: { kind: 'take' } }, at('10:25')))
      await createCasework({ pg, model: scriptedModel }).handle(said(ANNA, 'Thanks, it works again!', at('10:40')))

      expect((await jobOf(pg, jobId)).status).toBe('to_do')
    }))

  it('raising to urgent on a Saturday makes it due now and texts the colleague on call in the team', () =>
    rolledBack(root, async (pg) => {
      const { jobId } = await wifiCase(pg)
      await agentDoes(pg, '10:30', call('updateJob', { jobId, change: 'urgency', urgency: 'urgent', reason: 'The guest works from the flat' }))

      const alerts = await query<{ dedupe_key: string }>(pg, `select dedupe_key from notifications where job_id = $1`, [jobId])
      const job = await jobOf(pg, jobId)
      // Due at once: the agent's decision at 10:30 (row times are a millisecond apart).
      expect({ urgency: job.urgency, dueSecond: Math.floor(job.due_at.getTime() / 1000), alerts }).toEqual({
        urgency: 'urgent',
        dueSecond: new Date(at('10:30')).getTime() / 1000,
        alerts: [{ dedupe_key: `job:${jobId}:urgent_on_call` }],
      })
    }))

  it('handing to another team leaves it for that team to take', () =>
    rolledBack(root, async (pg) => {
      const { caseId, jobId } = await wifiCase(pg)
      await agentDoes(pg, '10:30', call('updateJob', { jobId, change: 'handTo', team: 'guest_experience', reason: 'The guest asks for a refund' }))

      expect(await jobOf(pg, jobId)).toMatchObject({ handed_to_id: GUEST_EXPERIENCE, held_by_id: null })
      expect(await caseTimeline(pg, caseId)).toContainEqual({ kind: 'job_handed_to', visibility: 'internal' })
    }))

  it('a job Jonas holds is neither handed on nor cancelled by the agent: he decides', () =>
    rolledBack(root, async (pg) => {
      const { caseId, jobId } = await wifiCase(pg)
      await createCasework({ pg, model: scriptedModel }).handle(event(management(JONAS), { type: 'job.changed', jobId, change: { kind: 'take' } }, at('10:25')))
      await agentDoes(pg, '10:30', call('updateJob', { jobId, change: 'handTo', team: 'guest_experience', reason: 'The guest asks for a refund' }))
      await agentDoes(pg, '10:31', call('updateJob', { jobId, change: 'cancel', reason: 'not needed' }))

      expect(await jobOf(pg, jobId)).toMatchObject({ status: 'to_do', held_by_id: JONAS })
      expect((await caseTimeline(pg, caseId)).filter((e) => e.kind === 'agent_tool_refused')).toHaveLength(2)
    }))

  it("the agent cannot change another guest's job, and says so on the timeline", () =>
    rolledBack(root, async (pg) => {
      const anna = await wifiCase(pg)
      const camille = await createCasework({ pg, model: proposing(call('openCase', { title: 'Noise', guestTitle: 'Noise', urgency: 'low' })) }).handle(
        said(CAMILLE, 'The neighbours are loud.', at('10:30')),
      )
      await createCasework({ pg, model: proposing(call('updateJob', { jobId: anna.jobId, change: 'cancel', reason: 'not needed' })) }).handle(
        said(CAMILLE, 'Hello?', at('10:35')),
      )

      expect((await jobOf(pg, anna.jobId)).status).toBe('to_do')
      expect(await caseTimeline(pg, camille.changed.cases[0])).toContainEqual({ kind: 'agent_tool_refused', visibility: 'internal' })
    }))

  it('a cancel without a reason is refused', () =>
    rolledBack(root, async (pg) => {
      const { jobId } = await wifiCase(pg)
      await agentDoes(pg, '10:30', call('updateJob', { jobId, change: 'cancel' }))
      expect((await jobOf(pg, jobId)).status).toBe('to_do')
    }))

  it('while a colleague holds the conversation, the update is only suggested', () =>
    rolledBack(root, async (pg) => {
      const { caseId, jobId } = await wifiCase(pg)
      await createCasework({ pg, model: scriptedModel }).handle(event(admin(), { type: 'staff.tookOver', caseId }, at('10:25')))
      await agentDoes(pg, '10:30', call('updateJob', { jobId, change: 'cancel', reason: 'not needed' }))

      expect((await jobOf(pg, jobId)).status).toBe('to_do')
      expect(await caseTimeline(pg, caseId)).toContainEqual({ kind: 'agent_suggested', visibility: 'internal' })
    }))
})

describe('linking a job to another case', () => {
  /** Anna's building job for the heating, and Camille's case in the same building. */
  async function buildingJobAndCamille(pg: Pg, scope: 'building' | 'unit') {
    const anna = await createCasework({
      pg,
      model: proposing(
        call('openCase', { title: 'No heating', guestTitle: 'Heating', urgency: 'high' }),
        call('openJob', { kind: 'check', title: 'Check the heating', scope, team: 'property_management', urgency: 'high' }),
      ),
    }).handle(said(ANNA, 'No heating.', at('10:20')))
    const camille = await createCasework({ pg, model: proposing(call('openCase', { title: 'Cold flat', guestTitle: 'Heating', urgency: 'high' })) }).handle(
      said(CAMILLE, 'It is cold here.', at('10:30')),
    )
    return { jobId: anna.changed.jobs[0], camilleCase: camille.changed.cases[0] }
  }

  const servedBy = async (pg: Pg, jobId: string) =>
    (await query<{ case_id: string }>(pg, `select case_id from case_jobs where job_id = $1 order by case_id`, [jobId])).map((r) => r.case_id)

  it('a building job also serves a case in the same building', () =>
    rolledBack(root, async (pg) => {
      const { jobId, camilleCase } = await buildingJobAndCamille(pg, 'building')
      await agentDoes(pg, '10:40', call('updateJob', { jobId, change: 'link', caseId: camilleCase }))
      expect(await servedBy(pg, jobId)).toContain(camilleCase)
    }))

  it("the agent cannot cancel a building job that also serves Camille's open case", () =>
    rolledBack(root, async (pg) => {
      const { jobId, camilleCase } = await buildingJobAndCamille(pg, 'building')
      await agentDoes(pg, '10:40', call('updateJob', { jobId, change: 'link', caseId: camilleCase }))
      await agentDoes(pg, '10:45', call('updateJob', { jobId, change: 'cancel', reason: 'Anna does not need it any more' }))
      expect((await jobOf(pg, jobId)).status).toBe('to_do')
    }))

  it("a job for Anna's unit cannot serve Camille's case in another unit", () =>
    rolledBack(root, async (pg) => {
      const { jobId, camilleCase } = await buildingJobAndCamille(pg, 'unit')
      await agentDoes(pg, '10:40', call('updateJob', { jobId, change: 'link', caseId: camilleCase }))
      expect(await servedBy(pg, jobId)).not.toContain(camilleCase)
    }))
})

describe('timers wake the agent', () => {
  const timer = (jobId: string, reason: 'due' | 'wait_over', time: string) =>
    event({ kind: 'system', source: 'timer' }, { type: 'time.passed', jobId, reason }, at(time))

  it('a high job nobody took in 15 minutes is raised to urgent, on the case timeline', () =>
    rolledBack(root, async (pg) => {
      const first = await createCasework({
        pg,
        model: proposing(
          call('openCase', { title: 'Broken window', guestTitle: 'Window', urgency: 'high' }),
          call('openJob', { kind: 'repair', title: 'Fix the window', scope: 'unit', team: 'property_management', urgency: 'high' }),
        ),
      }).handle(said(ANNA, 'The window is broken.', at('10:20')))
      const [caseId, jobId] = [first.changed.cases[0], first.changed.jobs[0]]

      const outcome = await createCasework({ pg, model: scriptedModel }).handle(timer(jobId, 'wait_over', '10:36'))

      expect({ urgency: (await jobOf(pg, jobId)).urgency, replies: outcome.replies }).toEqual({ urgency: 'urgent', replies: [] })
      expect((await caseTimeline(pg, caseId)).map((e) => e.kind)).toEqual(expect.arrayContaining(['wait_over', 'job_urgency_changed']))
    }))

  it('an overdue job somebody holds is left to them', () =>
    rolledBack(root, async (pg) => {
      const { jobId } = await wifiCase(pg)
      await createCasework({ pg, model: scriptedModel }).handle(event(management(JONAS), { type: 'job.changed', jobId, change: { kind: 'take' } }, at('10:25')))
      await createCasework({ pg, model: scriptedModel }).handle(timer(jobId, 'due', '18:05'))
      expect((await jobOf(pg, jobId)).urgency).toBe('medium')
    }))

  it('a cancelled job gets no timer', () =>
    rolledBack(root, async (pg) => {
      const { caseId, jobId } = await wifiCase(pg)
      await agentDoes(pg, '10:30', call('updateJob', { jobId, change: 'cancel', reason: 'not needed' }))
      await createCasework({ pg, model: scriptedModel }).handle(timer(jobId, 'due', '18:05'))
      expect((await caseTimeline(pg, caseId)).map((e) => e.kind)).not.toContain('job_overdue')
    }))
})

