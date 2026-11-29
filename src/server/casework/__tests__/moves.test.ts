import { afterAll, expect, it } from 'vitest'
import type { Actor } from '../../../domain/events/index.ts'
import { scriptedModel, type AgentModel } from '../../agent/index.ts'
import { createPg, type Pg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createTimers } from '../../timers/index.ts'
import { fixedClock } from '../../clock/index.ts'
import { createCasework, type Casework } from '../index.ts'
import { ANNA, CAMILLE, event, GUEST_EXPERIENCE, guest, guestExperience, needsYouReasonOf, quietBuildingOf, PRIYA, query, said } from './fixtures.ts'

// S01 13:30 "book us a hotel for tonight" and 17:10 "move to another
// apartment or money back", through casework.handle with the scripted agent,
// against the local database (rolled back). data/HOW_WE_WORK.md §10.

const root = createPg()
afterAll(() => root.end())

const SARAH = 'rsv-03585cf0370c' // in Lindenhof Balcony 21 until 29 Nov
/**
 * Each test, rolled back, starts with a quiet building around Balcony 21 (no open case or building job): the flat
 * Anna is offered. A case or building job left there (by the e2e run or the dev app) would keep it out of her options.
 */
const quiet = (fn: (pg: Pg) => Promise<void>) =>
  rolledBack(root, async (pg) => {
    await quietBuildingOf(pg, SARAH, at('09:00'))
    await fn(pg)
  })

const CENTRAL_OPS = 'd615bfffe2e77d0a4438ee2d'
const FELIX = 'b98583a0916569eacd8924b7'
const BALCONY_21 = 'unt-6afae923ccc8'
const MOVE_BALCONY = `move-${BALCONY_21}`
const DANIEL = 'rsv-198d6c3f0eda'
const felix: Actor = { kind: 'colleague', personId: FELIX, teamId: CENTRAL_OPS, role: 'central_ops' }
const at = (time: string) => `2026-11-28T${time}:00+01:00`
const one = async <T>(pg: Pg, sql: string, params: unknown[] = []) => (await query<T>(pg, sql, params))[0]

const choose = (casework: Casework, jobId: string, optionId: string, time: string) =>
  casework.handle(event(felix, { type: 'job.changed', jobId, change: { kind: 'choose', optionId } }, at(time)))
const answer = (casework: Casework, reservationId: string, caseId: string, offerId: string, yes: boolean, time: string) =>
  casework.handle(event(guest(reservationId), { type: 'guest.answered', caseId, offerId, answer: yes ? 'yes' : 'no' }, at(time)))
const openOffer = (pg: Pg, caseId: string) =>
  one<{ id: string; kind: string; unit_resource_id: string | null; nights_from: string; nights_to: string; amount_eur: string | null }>(
    pg,
    `select id::text, kind, unit_resource_id, nights_from::text, nights_to::text, amount_eur::text from offers where case_id = $1 and status = 'open'`,
    [caseId],
  )
const jobState = (pg: Pg, jobId: string) =>
  one(pg, `select status, waiting_for, decision, handed_to_id, held_by_id from jobs where id = $1`, [jobId])
const optionIds = async (pg: Pg, jobId: string) =>
  (await one<{ ids: string[] }>(pg, `select array(select o ->> 'id' from jsonb_array_elements(decision_options) o) as ids from jobs where id = $1`, [jobId])).ids

it('S01: a hotel for tonight, then the rest of the stay: one option at a time, the guest says yes or no, a refund goes to Guest Experience', () =>
  quiet(async (pg) => {
    const casework = createCasework({ pg, model: scriptedModel })

    // 13:30 Anna asks for a hotel tonight. No Arbio flat is free tonight: Central Ops gets a hotel up to the cap, or a refund of the night.
    const asked = await casework.handle(said(ANNA, 'Our son has a runny nose now. Can you book us a hotel for tonight? We would pay later if you do not.', at('13:30')))
    const caseId = asked.changed.cases[0]
    const hotelJob = asked.changed.jobs[0]
    expect(await one(pg, `select kind, handed_to_id, status, waiting_for, urgency from jobs where id = $1`, [hotelJob])).toEqual({
      kind: 'move',
      handed_to_id: CENTRAL_OPS,
      status: 'waiting',
      waiting_for: 'decision',
      urgency: 'high',
    })
    expect(await optionIds(pg, hotelJob)).toEqual(['hotel'])
    expect(asked.replies).toHaveLength(1)
    expect(asked.replies[0].text).toMatch(/No other Arbio apartment is free/)

    // Felix offers the hotel: Anna gets that one option, the job waits for her.
    const offered = await choose(casework, hotelJob, 'hotel', '13:45')
    expect(offered.refused).toBeUndefined()
    expect(offered.replies.map((r) => r.text)).toEqual(['We have one option for you: A hotel nearby for tonight. Please answer yes or no on your request by 14:45.'])
    expect(await jobState(pg, hotelJob)).toMatchObject({ status: 'waiting', waiting_for: 'guest', decision: 'hotel' })
    const hotel = await openOffer(pg, caseId)
    expect(hotel).toMatchObject({ kind: 'hotel', nights_from: '2026-11-28', nights_to: '2026-11-29' })

    // Another guest cannot answer Anna's offer.
    expect((await answer(casework, CAMILLE, caseId, hotel.id, true, '13:50')).refused?.code).toBe('not_found')

    // Anna says yes: Central Ops books it. Answering again is refused.
    const yes = await answer(casework, ANNA, caseId, hotel.id, true, '14:00')
    expect(yes.replies.map((r) => r.text)).toEqual(['You said yes. We are booking it now.'])
    expect(await jobState(pg, hotelJob)).toMatchObject({ status: 'in_progress', waiting_for: null, held_by_id: FELIX })
    expect((await answer(casework, ANNA, caseId, hotel.id, false, '14:01')).refused?.code).toBe('conflict')

    // 17:10 Anna wants to move or get money back. Tonight is covered by the hotel: the options start on Sunday,
    // and Lindenhof Balcony 21 (same address) is free from Sunday.
    const later = await casework.handle(said(ANNA, 'So we will be cold until Monday?? We want to move to another apartment or get money back.', at('17:10')))
    const restJob = later.changed.jobs.find((j) => j !== hotelJob)!
    expect(await optionIds(pg, restJob)).toEqual([MOVE_BALCONY, 'hotel', 'refund'])
    expect(later.replies[0]?.text).toMatch(/There may be a free Arbio apartment for you/)

    // Felix offers the move. While Anna has not answered, nothing else can be offered: one option at a time.
    await choose(casework, restJob, MOVE_BALCONY, '17:20')
    const move = await openOffer(pg, caseId)
    expect(move).toMatchObject({ kind: 'move', unit_resource_id: BALCONY_21, nights_from: '2026-11-29', nights_to: '2026-12-01' })

    // Anna says no: back to Central Ops, and the move cannot be offered again.
    await answer(casework, ANNA, caseId, move.id, false, '17:30')
    expect(await jobState(pg, restJob)).toMatchObject({ status: 'waiting', waiting_for: 'decision', decision: null })
    expect((await choose(casework, restJob, MOVE_BALCONY, '17:35')).refused?.code).toBe('conflict')

    // Felix offers the refund of the two nights; Anna says yes; it goes to Guest Experience to send.
    await choose(casework, restJob, 'refund', '17:40')
    const refund = await openOffer(pg, caseId)
    expect(refund).toMatchObject({ kind: 'refund', amount_eur: '236.00' })
    await answer(casework, ANNA, caseId, refund.id, true, '17:45')
    expect(await jobState(pg, restJob)).toMatchObject({ status: 'in_progress', waiting_for: null, handed_to_id: GUEST_EXPERIENCE, held_by_id: null })

    // Felix marks the hotel booked: Anna is told.
    const booked = await casework.handle(event(felix, { type: 'job.changed', jobId: hotelJob, change: { kind: 'stage', stage: 'done' } }, at('18:00')))
    expect(booked.replies.map((r) => r.text)).toEqual(['Your hotel is booked.'])

    // Priya takes it and marks the refund sent: it reaches FinOps once, keyed to the job.
    await casework.handle(event(guestExperience(), { type: 'job.changed', jobId: restJob, change: { kind: 'take' } }, at('17:50')))
    const sent = await casework.handle(event(guestExperience(), { type: 'job.changed', jobId: restJob, change: { kind: 'stage', stage: 'done' } }, at('17:55')))
    expect(sent.refused).toBeUndefined()
    expect(await query(pg, `select kind::text, status::text, amount_eur::float as amount, case_id, requested_by_id from money_items where job_id = $1`, [restJob])).toEqual([
      { kind: 'refund', status: 'open', amount: 236, case_id: caseId, requested_by_id: PRIYA },
    ])

    // Guest Communication follows it on the case timeline.
    const timeline = await query<{ kind: string }>(pg, `select kind from events where case_id = $1 and visibility = 'internal' and kind like 'offer_%' order by occurred_at, id`, [caseId])
    expect(timeline.map((e) => e.kind)).toEqual(['offer_made', 'offer_answered', 'offer_made', 'offer_answered', 'offer_made', 'offer_answered'])
  }))

it('no answer is not a yes: the offer runs out, nothing is booked, and a person takes the case', () =>
  quiet(async (pg) => {
    const casework = createCasework({ pg, model: scriptedModel })
    const asked = await casework.handle(said(ANNA, 'Can you book us a hotel for tonight?', at('13:30')))
    const [caseId] = asked.changed.cases
    const [jobId] = asked.changed.jobs
    await choose(casework, jobId, 'hotel', '13:45')

    const timers = createTimers({ pg, casework, clock: fixedClock(at('14:46')) })
    await timers.tick()

    expect(await one(pg, `select status from offers where case_id = $1`, [caseId])).toEqual({ status: 'expired' })
    expect(await jobState(pg, jobId)).toMatchObject({ status: 'waiting', waiting_for: 'decision', decision: null })
    expect(await needsYouReasonOf(pg, caseId)).toBe('rule')
    // The guest can no longer say yes to it.
    const [{ id }] = await query<{ id: string }>(pg, `select id::text from offers where case_id = $1`, [caseId])
    expect((await answer(casework, ANNA, caseId, id, true, '14:50')).refused?.code).toBe('conflict')
  }))

it('a flat another guest holds for the same nights is never offered twice', () =>
  quiet(async (pg) => {
    const casework = createCasework({ pg, model: scriptedModel })
    // Sunday morning: Lindenhof Balcony 21 is free from tonight until Anna leaves.
    const asked = await casework.handle(said(ANNA, 'We want to move to another apartment or get money back.', '2026-11-29T09:00:00+01:00'))
    const [jobId] = asked.changed.jobs
    expect(await optionIds(pg, jobId)).toContain(MOVE_BALCONY)
    // Meanwhile Lindenhof Balcony 21 is offered to another guest for Monday night.
    await query(pg, `insert into cases (id, reservation_resource_id, title, guest_title, urgency) values ('C-1', $1, 'Move', 'Move', 'high')`, [DANIEL])
    await query(pg, `insert into jobs (id, kind, title, scope, reservation_resource_id, handed_to_id, urgency, due_at) values ('J-1', 'move', 'Move', 'reservation', $1, $2, 'high', now())`, [DANIEL, CENTRAL_OPS])
    await query(pg, `insert into offers (case_id, job_id, option_id, kind, unit_resource_id, nights_from, nights_to, title, details, answer_by)
      values ('C-1', 'J-1', $1, 'move', $2, '2026-11-30', '2026-12-01', 'Move', 'Move', now() + interval '1 hour')`, [MOVE_BALCONY, BALCONY_21])

    const refused = await casework.handle(event(felix, { type: 'job.changed', jobId, change: { kind: 'choose', optionId: MOVE_BALCONY } }, '2026-11-29T09:10:00+01:00'))
    expect(refused.refused?.code).toBe('conflict')
    expect(await one(pg, `select count(*)::int as n from offers where job_id = $1`, [jobId])).toEqual({ n: 0 })
  }))

it.each([
  ['an open building job keeps its flats out', 'to_do', null, false],
  ['a cancelled building job does not', 'cancelled', 'now()', true],
])('a problem in the building: %s', (_, status, cancelledAt, offered) =>
  quiet(async (pg) => {
    const casework = createCasework({ pg, model: scriptedModel })
    // A building job on Lindenhof Balcony 21's building.
    await query(
      pg,
      `insert into jobs (id, kind, title, scope, property_resource_id, handed_to_id, urgency, due_at, status, cancelled_at, cancel_reason)
       select 'J-9001', 'repair', 'Building check', 'multi_unit', b.resource_id, $1, 'medium', now(), $2::job_status, ${cancelledAt}, ${cancelledAt ? "'Not needed'" : 'null'}
       from units u join properties b on b.pms_id = u.parent_pms_id where u.resource_id = $3`,
      [CENTRAL_OPS, status, BALCONY_21],
    )
    const asked = await casework.handle(said(ANNA, 'We want to move to another apartment or get money back.', '2026-11-29T09:00:00+01:00'))
    expect((await optionIds(pg, asked.changed.jobs[0])).includes(MOVE_BALCONY)).toBe(offered)
  }))

it('an option whose first night has passed is not offered', () =>
  quiet(async (pg) => {
    const casework = createCasework({ pg, model: scriptedModel })
    const asked = await casework.handle(said(ANNA, 'Can you book us a hotel for tonight?', at('13:30')))
    const [jobId] = asked.changed.jobs
    const late = await casework.handle(event(felix, { type: 'job.changed', jobId, change: { kind: 'choose', optionId: 'hotel' } }, '2026-11-29T10:00:00+01:00'))
    expect(late.refused?.code).toBe('conflict')
  }))

it('a move job cancelled while the guest has its offer: the offer is withdrawn, and a late yes is refused, not applied', () =>
  quiet(async (pg) => {
    // The agent cancels the job when the guest writes CANCEL; otherwise it is the scripted agent.
    let jobId = ''
    const model: AgentModel = {
      name: 'cancels',
      decide: async (context, tools) =>
        context.trigger.kind === 'guest_message' && context.trigger.text === 'CANCEL'
          ? [{ name: 'updateJob', args: { jobId, change: 'cancel', reason: 'The guest found a place themselves.' } }]
          : scriptedModel.decide(context, tools),
    }
    const casework = createCasework({ pg, model })
    const asked = await casework.handle(said(ANNA, 'Can you book us a hotel for tonight?', at('13:30')))
    const [caseId] = asked.changed.cases
    jobId = asked.changed.jobs[0]
    await choose(casework, jobId, 'hotel', '13:45')
    const offer = await openOffer(pg, caseId)

    await casework.handle(said(ANNA, 'CANCEL', at('13:50')))
    expect(await one(pg, `select status from jobs where id = $1`, [jobId])).toEqual({ status: 'cancelled' })
    expect(await one(pg, `select status from offers where id = $1`, [offer.id])).toEqual({ status: 'withdrawn' })
    expect((await answer(casework, ANNA, caseId, offer.id, true, '13:55')).refused?.code).toBe('conflict')
  }))

/** A second open case on the stay, updated after the first, so the guest's next message lands on it. */
const secondCase = async (pg: Pg, reservationId: string) =>
  (
    await one<{ id: string }>(
      pg,
      `insert into cases (reservation_resource_id, title, guest_title, urgency, created_at, updated_at)
       values ($1, 'Noise at night', 'Noise', 'medium', now() + interval '1 day', now() + interval '1 day') returning id`,
      [reservationId],
    )
  ).id

it('nights refunded on one case of the stay are not prepared again on another case', () =>
  quiet(async (pg) => {
    const casework = createCasework({ pg, model: scriptedModel })
    // Anna's heating case: she accepts a refund for the rest of her stay.
    const asked = await casework.handle(said(ANNA, 'We want to move to another apartment or get money back.', at('13:30')))
    const [heating] = asked.changed.cases
    const [jobId] = asked.changed.jobs
    await choose(casework, jobId, 'refund', '13:40')
    const refund = await openOffer(pg, heating)
    await answer(casework, ANNA, heating, refund.id, true, '13:45')

    // Later she writes on her noise case, still open on the same stay, and asks for money back again.
    const noise = await secondCase(pg, ANNA)
    const again = await casework.handle(said(ANNA, 'I want my money back.', at('16:00')))
    expect(again.changed.jobs.filter((j) => j !== jobId)).toEqual([])
    expect(await one(pg, `select count(*)::int as n from case_jobs cj join jobs j on j.id = cj.job_id where cj.case_id = $1 and j.kind = 'move'`, [noise])).toEqual({ n: 0 })
    expect(again.replies.map((r) => r.text).join(' ')).toMatch(/already covered/)
  }))

it('one open offer per stay: an option is not offered on one case while the guest has one to answer on another', () =>
  quiet(async (pg) => {
    const casework = createCasework({ pg, model: scriptedModel })
    const first = await casework.handle(said(ANNA, 'Can you book us a hotel for tonight?', at('13:30')))
    const [heatingJob] = first.changed.jobs
    // Before Central Ops decides, Anna asks for a hotel again, on her noise case.
    const noise = await secondCase(pg, ANNA)
    const second = await casework.handle(said(ANNA, 'Can you book us a hotel for tonight?', at('13:35')))
    const noiseJob = second.changed.jobs.find((j) => j !== heatingJob)!
    expect(await one(pg, `select count(*)::int as n from case_jobs where case_id = $1 and job_id = $2`, [noise, noiseJob])).toEqual({ n: 1 })

    expect((await choose(casework, heatingJob, 'hotel', '13:45')).refused).toBeUndefined()
    expect((await choose(casework, noiseJob, 'hotel', '13:46')).refused?.code).toBe('conflict')
    expect(await one(pg, `select count(*)::int as n from offers o join cases c on c.id = o.case_id where c.reservation_resource_id = $1 and o.status = 'open'`, [ANNA])).toEqual({ n: 1 })

    // Once she said yes to the hotel, tonight is covered: no second hotel for the same night.
    const [heating] = first.changed.cases
    await answer(casework, ANNA, heating, (await openOffer(pg, heating)).id, true, '13:50')
    expect((await choose(casework, noiseJob, 'hotel', '13:55')).refused?.code).toBe('conflict')
    expect(await one(pg, `select count(*)::int as n from offers where job_id = $1`, [noiseJob])).toEqual({ n: 0 })
  }))

it('a cancelled move job lets go of the flat its accepted offer held', () =>
  quiet(async (pg) => {
    let jobId = ''
    const model: AgentModel = {
      name: 'cancels',
      decide: async (context, tools) =>
        context.trigger.kind === 'guest_message' && context.trigger.text === 'CANCEL'
          ? [{ name: 'updateJob', args: { jobId, change: 'cancel', reason: 'The guest stays after all.' } }]
          : scriptedModel.decide(context, tools),
    }
    const casework = createCasework({ pg, model })
    // Sunday morning: Anna accepts the move to Lindenhof Balcony 21.
    const sunday = (time: string) => `2026-11-29T${time}:00+01:00`
    const asked = await casework.handle(said(ANNA, 'We want to move to another apartment or get money back.', sunday('09:00')))
    const [caseId] = asked.changed.cases
    jobId = asked.changed.jobs[0]
    await casework.handle(event(felix, { type: 'job.changed', jobId, change: { kind: 'choose', optionId: MOVE_BALCONY } }, sunday('09:10')))
    const move = await openOffer(pg, caseId)
    await casework.handle(event(guest(ANNA), { type: 'guest.answered', caseId, offerId: move.id, answer: 'yes' }, sunday('09:15')))
    expect(await one(pg, `select status from offers where id = $1`, [move.id])).toEqual({ status: 'accepted' })

    await casework.handle(said(ANNA, 'CANCEL', sunday('09:30')))
    expect(await one(pg, `select status from jobs where id = $1`, [jobId])).toEqual({ status: 'cancelled' })
    expect(await one(pg, `select status from offers where id = $1`, [move.id])).toEqual({ status: 'withdrawn' })
  }))
