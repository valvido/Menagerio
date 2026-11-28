import { afterAll, describe, expect, it } from 'vitest'
import type { Actor } from '../../../domain/events/index.ts'
import { scriptedModel } from '../../agent/index.ts'
import { createPg, type Pg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createCasework } from '../index.ts'
import { ANNA, event, JONAS, management, query, said } from './fixtures.ts'

// S01 follow-up: Jonas asks the owner about the boiler in Loft 31, Frau Weiß
// (Lindenhof Grundbesitz) chooses "Repair Monday" in writing on her phone, and
// Jonas's decision is unblocked. Against the local database, rolled back.

const root = createPg()
afterAll(() => root.end())

const FRAU_WEISS: Actor = { kind: 'owner', personId: '7744564f62565b04b93a2314' } // owns the four Lindenhof flats
const AKSOY: Actor = { kind: 'owner', personId: '2fcb089de60880a30459fbe0' } // owns the Kanalblick flats
const at = (time: string) => `2026-11-28T${time}:00+01:00`

const answer = (owner: Actor, jobId: string, body: Record<string, unknown>, time: string) =>
  event(owner, { type: 'owner.answered', jobId, signedAs: 'Frau Weiß, Lindenhof Grundbesitz GmbH', ...body }, at(time))
const repairMonday = { answer: { kind: 'choose', optionId: 'monday', inWriting: true } }

/** Anna reports the heating; the scripted agent opens her case and the repair job with today's and Monday's offers. */
async function boilerJob(pg: Pg) {
  const casework = createCasework({ pg, model: scriptedModel })
  const first = await casework.handle(said(ANNA, 'The heating is off again, our son is cold.', at('10:20')))
  return { casework, caseId: first.changed.cases[0], jobId: first.changed.jobs[0] }
}

const jobRow = async (pg: Pg, jobId: string) =>
  (
    await query<Record<string, unknown>>(
      pg,
      `select status, waiting_for, decision, owner_consent, owner_choice, owner_signed_as, owner_call_asked_at is not null as call_asked, booked_for
       from jobs where id = $1`,
      [jobId],
    )
  )[0]

describe("the flat's owner answers in writing", () => {
  it('Jonas asks, Frau Weiß chooses Repair Monday, and Jonas choosing it books the technician', () =>
    rolledBack(root, async (pg) => {
      const { casework, jobId } = await boilerJob(pg)
      const asked = await casework.handle(event(management(JONAS), { type: 'job.changed', jobId, change: { kind: 'askOwner' } }, at('11:00')))
      expect(asked.refused).toBeUndefined()
      expect(await jobRow(pg, jobId)).toMatchObject({ status: 'waiting', waiting_for: 'owner_consent', owner_consent: 'asked' })

      const answered = await casework.handle(answer(FRAU_WEISS, jobId, repairMonday, '11:30'))
      expect({ refused: answered.refused, jobs: answered.changed.jobs, replies: answered.replies }).toEqual({ refused: undefined, jobs: [jobId], replies: [] })
      expect(await jobRow(pg, jobId)).toMatchObject({
        status: 'waiting',
        waiting_for: 'decision',
        decision: null,
        owner_consent: 'given',
        owner_choice: 'monday',
        owner_signed_as: 'Frau Weiß, Lindenhof Grundbesitz GmbH',
      })
      const [line] = await query<{ actor_kind: string; actor_person_id: string; summary: string }>(
        pg,
        `select actor_kind::text, actor_person_id, summary from events where job_id = $1 and kind = 'owner_consent_given'`,
        [jobId],
      )
      expect(line).toEqual({
        actor_kind: 'owner',
        actor_person_id: FRAU_WEISS.kind === 'owner' ? FRAU_WEISS.personId : '',
        summary: 'Frau Weiß, Lindenhof Grundbesitz GmbH chose in writing: Monday 08:00, normal rate. Decide now',
      })

      const decided = await casework.handle(event(management(JONAS), { type: 'job.changed', jobId, change: { kind: 'choose', optionId: 'monday' } }, at('11:40')))
      expect(decided.replies.map((r) => r.text)).toEqual(['A technician comes on Monday 30 November at 08:00.'])
      expect(await jobRow(pg, jobId)).toMatchObject({ status: 'in_progress', waiting_for: null, decision: 'monday', booked_for: new Date('2026-11-30T08:00:00+01:00') })
    }))

  it('"Call me first" keeps the job waiting for the owner, signed', () =>
    rolledBack(root, async (pg) => {
      const { casework, jobId } = await boilerJob(pg)
      await casework.handle(event(management(JONAS), { type: 'job.changed', jobId, change: { kind: 'askOwner' } }, at('11:00')))
      await casework.handle(answer(FRAU_WEISS, jobId, { answer: { kind: 'call' } }, '11:30'))
      expect(await jobRow(pg, jobId)).toMatchObject({ waiting_for: 'owner_consent', owner_consent: 'asked', call_asked: true, owner_choice: null })
    }))

  it("another owner cannot answer for Frau Weiß's flat, and learns nothing about the job", () =>
    rolledBack(root, async (pg) => {
      const { casework, jobId } = await boilerJob(pg)
      await casework.handle(event(management(JONAS), { type: 'job.changed', jobId, change: { kind: 'askOwner' } }, at('11:00')))
      const outcome = await casework.handle(answer(AKSOY, jobId, repairMonday, '11:30'))
      expect(outcome.refused).toEqual({ code: 'not_found', reason: `no job ${jobId}` })
      expect(await jobRow(pg, jobId)).toMatchObject({ waiting_for: 'owner_consent', owner_choice: null })
    }))

  it('an answer when nothing waits for the owner changes nothing', () =>
    rolledBack(root, async (pg) => {
      const { casework, jobId } = await boilerJob(pg)
      const outcome = await casework.handle(answer(FRAU_WEISS, jobId, repairMonday, '11:30'))
      expect(outcome.refused?.code).toBe('conflict')
      expect(await jobRow(pg, jobId)).toMatchObject({ waiting_for: 'decision', owner_consent: null })
    }))
})
