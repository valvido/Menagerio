import { afterAll, expect, it } from 'vitest'
import { scriptedModel } from '../../agent/index.ts'
import { createPg, type Pg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createCasework, type Casework } from '../index.ts'
import { admin, ANNA, AYLIN, CAMILLE, event, JONAS, KOWALCZYK, management, needsYouReasonOf, openDrafts, PM_BERLIN, query, said, SOPHIE } from './fixtures.ts'

// S01, the heating stops on a cold Saturday, end to end through casework.handle
// with the scripted agent, against the local database (rolled back).
// jury-technical-documentation/user-scenarios.md and data/SITUATIONS.md.

const root = createPg()
afterAll(() => root.end())

const at = (time: string) => `2026-11-28T${time}:00+01:00`
const one = async <T>(pg: Pg, sql: string, params: unknown[] = []) => (await query<T>(pg, sql, params))[0]
const guestLines = async (pg: Pg, reservationId: string) =>
  (
    await query<{ guest_line: string }>(
      pg,
      `select e.guest_line from events e
       where e.visibility = 'guest' and (
         e.case_id in (select id from cases where reservation_resource_id = $1)
         or (e.case_id is null and e.job_id in (select cj.job_id from case_jobs cj join cases c on c.id = cj.case_id where c.reservation_resource_id = $1)))
       order by e.occurred_at, e.id`,
      [reservationId],
    )
  ).map((r) => r.guest_line)

it('S01: heating stops, Property Management decides, the building is checked, Anna talks to a person, the repair is checked and the case resolved', () =>
  rolledBack(root, async (pg) => {
    const casework: Casework = createCasework({ pg, model: scriptedModel })
    const timesUsed = async () => (await one<{ n: number }>(pg, `select times_used as n from rules where title = 'No heating or hot water in the unit'`)).n
    const usedBefore = await timesUsed()

    // 1 · 10:20 Anna writes. The agent opens an urgent case and a repair job waiting for Property Management Berlin to decide.
    const first = await casework.handle(said(ANNA, 'The heating is off again, the boiler shows F.28. Our two year old son is cold.', at('10:20')))
    const annaCase = first.changed.cases[0]
    const repairJob = first.changed.jobs[0]
    expect(first.replies.map((r) => r.reservationId)).toEqual([ANNA])
    expect(await one(pg, `select status, urgency, guest_title from cases where id = $1`, [annaCase])).toEqual({ status: 'in_progress', urgency: 'urgent', guest_title: 'Heating' })
    expect(
      await one(pg, `select kind, scope, unit_resource_id, handed_to_id, dispatched_to_id, urgency, status, waiting_for, due_at, jsonb_array_length(decision_options) as options from jobs where id = $1`, [repairJob]),
    ).toEqual({
      kind: 'repair',
      scope: 'unit',
      unit_resource_id: 'unt-a80ad179fd0b',
      handed_to_id: PM_BERLIN,
      dispatched_to_id: KOWALCZYK,
      urgency: 'urgent',
      status: 'waiting',
      waiting_for: 'decision',
      due_at: new Date(at('10:20')),
      options: 2,
    })
    expect(await timesUsed()).toBe(usedBefore + 1)
    // Anna's case follows the seeded heating workflow: she tried the reset already, so straight to the repair job, then it waits for the work.
    const run = () => one<{ status: string; current_step_id: string | null; path: string[] }>(
      pg,
      `select status, current_step_id, array(select s ->> 'stepId' || ':' || (s ->> 'outcome') from jsonb_array_elements(steps) s) as path from workflow_runs where case_id = $1`,
      [annaCase],
    )
    expect(await run()).toEqual({ status: 'running', current_step_id: 'repair_checked', path: ['tried_reset:worked', 'repair_job:worked'] })

    // 2 · 10:40 Camille in Garden Flat 02, same building: her own case, and one building check that serves both.
    const camille = await casework.handle(said(CAMILLE, 'Hello, we have no heating either since this morning.', at('10:40')))
    const camilleCase = camille.changed.cases.find((c) => c !== annaCase)!
    const buildingJob = camille.changed.jobs[0]
    expect(await one(pg, `select kind, scope, property_resource_id, urgency from jobs where id = $1`, [buildingJob])).toEqual({
      kind: 'check',
      scope: 'multi_unit',
      property_resource_id: 'bld-650cdd7b0c00',
      urgency: 'urgent',
    })
    expect((await query(pg, `select case_id from case_jobs where job_id = $1 order by case_id`, [buildingJob])).map((r) => r.case_id)).toEqual(
      [annaCase, camilleCase].sort(),
    )

    // 3 · 11:20 Jonas chooses today 16:00. He holds the job, the technician is booked, Anna is told when.
    const chosen = await casework.handle(event(management(JONAS), { type: 'job.changed', jobId: repairJob, change: { kind: 'choose', optionId: 'today' } }, at('11:20')))
    expect(chosen.replies).toEqual([{ reservationId: ANNA, caseId: annaCase, text: 'A technician comes today at 16:00.' }])
    expect(await one(pg, `select status, held_by_id, booked_for from jobs where id = $1`, [repairJob])).toEqual({
      status: 'in_progress',
      held_by_id: JONAS,
      booked_for: new Date(at('16:00')),
    })

    // 4 · 12:00 Anna asks for a person: Needs you, with a handover note and a draft for the colleague.
    await casework.handle(said(ANNA, 'I want to talk to a person please.', at('12:00')))
    expect(await needsYouReasonOf(pg, annaCase)).toBe('guest_asked')
    const [draft] = await openDrafts(pg, annaCase)
    expect(draft).toBeDefined()
    const handover = await one<{ status: string; handover_note: string }>(pg, `select status, handover_note from cases where id = $1`, [annaCase])
    expect(handover.status).toBe('needs_you')
    expect(handover.handover_note).toContain('Heating technician for Lindenhof Loft 31')
    // A person has the case now: the workflow ends here.
    expect((await run()).status).toBe('handed_to_person')

    // 5 · 12:05 Aylin takes over and sends the agent's draft, edited.
    await casework.handle(event(admin(), { type: 'staff.tookOver', caseId: annaCase }, at('12:05')))
    const sent = await casework.handle(
      event(admin(), { type: 'draft.sent', caseId: annaCase, draftId: draft.id, edited: 'Hi Anna, Aylin here. The technician comes at 16:00.' }, at('12:06')),
    )
    expect(sent.refused).toBeUndefined()
    expect(await one(pg, `select status, taken_over_by_id from cases where id = $1`, [annaCase])).toEqual({ status: 'in_progress', taken_over_by_id: AYLIN })

    // 6 · 12:10 Anna answers; Aylin holds the conversation, so the agent drafts for her.
    const whileAylin = await casework.handle(said(ANNA, 'Thank you Aylin.', at('12:10')))
    expect(whileAylin.replies).toEqual([])
    expect(await openDrafts(pg, annaCase)).toHaveLength(1)
    await casework.handle(event(admin(), { type: 'staff.handedBack', caseId: annaCase }, at('12:15')))

    // 7 · 13:00 Sophie checks the building herself: done when she reports it fixed. Camille now waits on confirming.
    for (const [change, time] of [[{ kind: 'take' }, '13:00'], [{ kind: 'stage', stage: 'on_site' }, '13:20'], [{ kind: 'report', outcome: 'fixed_on_site', report: 'Building heating fine, the problem is in the units' }, '13:40']] as const) {
      const outcome = await casework.handle(event(management(SOPHIE), { type: 'job.changed', jobId: buildingJob, change }, at(time)))
      expect(outcome.refused).toBeUndefined()
    }
    expect(await one(pg, `select status from cases where id = $1`, [camilleCase])).toEqual({ status: 'waiting_on_guest' })
    expect(await one(pg, `select status from cases where id = $1`, [annaCase])).toEqual({ status: 'in_progress' })

    // 8 · 17:10 The technician fixed it. Done means checked: reporting does not finish a dispatched job, checking does.
    await casework.handle(event(management(JONAS), { type: 'job.changed', jobId: repairJob, change: { kind: 'report', outcome: 'fixed_on_site', report: 'New ignition electrode' } }, at('17:10')))
    const notYet = await casework.handle(event(management(JONAS), { type: 'job.changed', jobId: repairJob, change: { kind: 'stage', stage: 'done' } }, at('17:11')))
    expect(notYet.refused?.code).toBe('conflict')
    const checked = await casework.handle(event(management(SOPHIE), { type: 'job.changed', jobId: repairJob, change: { kind: 'check' } }, at('17:30')))
    expect(checked.replies).toEqual([{ reservationId: ANNA, caseId: annaCase, text: 'The repair is done. Is everything working again?' }])
    expect(await one(pg, `select status from cases where id = $1`, [annaCase])).toEqual({ status: 'waiting_on_guest' })

    // 9 · 17:45 Anna confirms: every job done and the guest confirmed, so the case is resolved.
    await casework.handle(said(ANNA, 'Yes, it is warm again, thank you!', at('17:45')))
    expect(await one(pg, `select status from cases where id = $1`, [annaCase])).toEqual({ status: 'resolved' })

    // What Anna saw on her request status: only guest lines, nothing internal.
    expect(await guestLines(pg, ANNA)).toEqual([
      'We got your request.',
      'We are booking a heating technician.',
      'We are sending someone to check.', // Camille's agent opened the building check; Anna gets the fixed line, not its words
      'A technician comes today at 16:00.',
      'A colleague from our local team has taken on your request and will check it.',
      'Someone from our team is on site.',
      'The check is done.',
      'The repair is done.',
      'Your request is resolved.',
    ])
  }))
