import { afterAll, expect, it } from 'vitest'
import type { Actor } from '../../../domain/events/index.ts'
import { scriptedModel } from '../../agent/index.ts'
import { createPg, type Pg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createCasework, type Casework } from '../index.ts'
import { admin, event, guest, query } from './fixtures.ts'

// S08 and the Central Ops calendar (plan package 19): the Kanalblick double
// booking. Robert Kline (Expedia, 3 to 6 Dec, booked last) and Mei Tanaka
// (Airbnb, 4 to 7 Dec) both paid for Kanalblick Work and Stay. Felix holds a
// replacement flat, Robert is told in his chat and says yes, and his booking
// moves. Through casework.handle against the local database (rolled back).

const root = createPg()
afterAll(() => root.end())

const CENTRAL_OPS = 'd615bfffe2e77d0a4438ee2d'
const FELIX = 'b98583a0916569eacd8924b7'
const felix: Actor = { kind: 'colleague', personId: FELIX, teamId: CENTRAL_OPS, role: 'central_ops' }
const ROBERT = 'rsv-e4c67947410e'
const WORK_AND_STAY = 'unt-467bd4d4d64f'
const KANALBLICK_LOFT = 'unt-01c572fed84c'
const LINDENHOF_STUDIO = 'unt-04d1cfc2733a'
const SATURDAY = '2026-11-28T15:00:00+01:00'
const MESSAGE = 'Hello Robert, Kanalblick Work and Stay was booked twice for your dates. We are very sorry. We have held another apartment for you.'

const one = async <T>(pg: Pg, sql: string, params: unknown[] = []) => (await query<T>(pg, sql, params))[0]
const hold = (casework: Casework, unitId: string, as: Actor = felix, reservationId = ROBERT) =>
  casework.handle(event(as, { type: 'move.held', reservationId, unitId, reason: 'double_booking', message: MESSAGE }, SATURDAY))

it('Felix holds Kanalblick Loft for Robert: the flat is held, Robert reads the apology and the one option in his chat, and nothing else is booked yet', () =>
  rolledBack(root, async (pg) => {
    const casework = createCasework({ pg, model: scriptedModel })
    const held = await hold(casework, KANALBLICK_LOFT)
    expect(held.refused).toBeUndefined()
    const [jobId] = held.changed.jobs
    const job = await one(pg, `select kind, handed_to_id, status, waiting_for, decision, held_by_id from jobs where id = $1`, [jobId])
    const offer = await one(pg, `select kind, unit_resource_id, nights_from::text, nights_to::text, status from offers where job_id = $1`, [jobId])
    const lines = await query<{ guest_line: string }>(
      pg,
      `select e.guest_line from events e
       where e.visibility = 'guest' and (e.case_id in (select id from cases where reservation_resource_id = $1)
         or e.job_id in (select cj.job_id from case_jobs cj join cases c on c.id = cj.case_id where c.reservation_resource_id = $1))
       order by e.occurred_at, e.id`,
      [ROBERT],
    )
    const unit = await one(pg, `select unit_resource_id from reservations where resource_id = $1`, [ROBERT])
    expect({ job, offer, lines: lines.map((l) => l.guest_line.slice(0, 40)), unit }).toEqual({
      job: { kind: 'move', handed_to_id: CENTRAL_OPS, status: 'waiting', waiting_for: 'guest', decision: `move-${KANALBLICK_LOFT}`, held_by_id: FELIX },
      offer: { kind: 'move', unit_resource_id: KANALBLICK_LOFT, nights_from: '2026-12-03', nights_to: '2026-12-06', status: 'open' },
      lines: [MESSAGE.slice(0, 40), 'We have one option for you: Move to Kana'],
      unit: { unit_resource_id: WORK_AND_STAY },
    })
  }))

it('Robert says yes: his booking moves to Kanalblick Loft, and the double booking is gone', () =>
  rolledBack(root, async (pg) => {
    const casework = createCasework({ pg, model: scriptedModel })
    const held = await hold(casework, KANALBLICK_LOFT)
    const offer = await one<{ id: string; case_id: string }>(pg, `select id::text, case_id from offers where job_id = $1`, [held.changed.jobs[0]])
    const yes = await casework.handle(event(guest(ROBERT), { type: 'guest.answered', caseId: offer.case_id, offerId: offer.id, answer: 'yes' }, '2026-11-28T15:20:00+01:00'))
    expect(yes.refused).toBeUndefined()
    const after = await one(pg, `select r.unit_resource_id, r.doc ->> 'listingName' as listing from reservations r where resource_id = $1`, [ROBERT])
    const clashes = await one<{ n: number }>(
      pg,
      `select count(*)::int as n from reservations a join reservations b on a.unit_resource_id = b.unit_resource_id and a.resource_id < b.resource_id
       where a.unit_resource_id = $1 and a.lifecycle_state <> 'cancelled' and b.lifecycle_state <> 'cancelled'
         and a.arrival_date < b.departure_date and b.arrival_date < a.departure_date`,
      [WORK_AND_STAY],
    )
    expect({ after, clashes: clashes.n }).toEqual({ after: { unit_resource_id: KANALBLICK_LOFT, listing: 'Kanalblick Loft' }, clashes: 0 })
  }))

it('a flat booked since it was held is never moved into: Robert is told it is gone, Central Ops chooses again, and a person takes the case', () =>
  rolledBack(root, async (pg) => {
    const casework = createCasework({ pg, model: scriptedModel })
    const held = await hold(casework, KANALBLICK_LOFT)
    const [jobId] = held.changed.jobs
    const offer = await one<{ id: string; case_id: string }>(pg, `select id::text, case_id from offers where job_id = $1`, [jobId])
    // Meanwhile Tim Krüger's stay on Kanalblick Loft was moved forward into Robert's nights.
    await query(pg, `update reservations set arrival_date = '2026-12-05' where resource_id = 'rsv-92fda622ad05'`)
    await casework.handle(event(guest(ROBERT), { type: 'guest.answered', caseId: offer.case_id, offerId: offer.id, answer: 'yes' }, '2026-11-28T15:20:00+01:00'))
    expect({
      unit: await one(pg, `select unit_resource_id from reservations where resource_id = $1`, [ROBERT]),
      offer: await one(pg, `select status from offers where id = $1::uuid`, [offer.id]),
      job: await one(pg, `select status, waiting_for from jobs where id = $1`, [jobId]),
      kase: await one(pg, `select status from cases where id = $1`, [offer.case_id]),
    }).toEqual({
      unit: { unit_resource_id: WORK_AND_STAY },
      offer: { status: 'withdrawn' },
      job: { status: 'waiting', waiting_for: 'decision' },
      kase: { status: 'needs_you' },
    })
  }))

it('Robert says no: his booking stays where it is, and Central Ops chooses again', () =>
  rolledBack(root, async (pg) => {
    const casework = createCasework({ pg, model: scriptedModel })
    const held = await hold(casework, KANALBLICK_LOFT)
    const [jobId] = held.changed.jobs
    const offer = await one<{ id: string; case_id: string }>(pg, `select id::text, case_id from offers where job_id = $1`, [jobId])
    await casework.handle(event(guest(ROBERT), { type: 'guest.answered', caseId: offer.case_id, offerId: offer.id, answer: 'no' }, '2026-11-28T15:20:00+01:00'))
    expect({
      unit: await one(pg, `select unit_resource_id from reservations where resource_id = $1`, [ROBERT]),
      job: await one(pg, `select status, waiting_for from jobs where id = $1`, [jobId]),
    }).toEqual({ unit: { unit_resource_id: WORK_AND_STAY }, job: { status: 'waiting', waiting_for: 'decision' } })
  }))

it.each([
  ['a flat booked on one of the nights', WORK_AND_STAY],
  ['a flat in another city', 'unt-a3bd2dc97b50'],
])('a flat that is not free or not in the same city is refused, and nothing is held: %s', (_, unitId) =>
  rolledBack(root, async (pg) => {
    const casework = createCasework({ pg, model: scriptedModel })
    const refused = await hold(casework, unitId)
    const held = await one<{ n: number }>(pg, `select count(*)::int as n from offers o join cases c on c.id = o.case_id where c.reservation_resource_id = $1`, [ROBERT])
    expect({ code: refused.refused?.code, held: held.n }).toEqual({ code: 'conflict', held: 0 })
  }))

it('one move at a time for a stay: a second hold for Robert is refused, and the flat stays held once', () =>
  rolledBack(root, async (pg) => {
    const casework = createCasework({ pg, model: scriptedModel })
    await hold(casework, KANALBLICK_LOFT)
    const second = await hold(casework, LINDENHOF_STUDIO)
    expect({ code: second.refused?.code, held: (await one<{ n: number }>(pg, `select count(*)::int as n from offers o join cases c on c.id = o.case_id where c.reservation_resource_id = $1`, [ROBERT])).n }).toEqual({
      code: 'conflict',
      held: 1,
    })
  }))

it('a flat held for one guest is not held for another on the same nights', () =>
  rolledBack(root, async (pg) => {
    const casework = createCasework({ pg, model: scriptedModel })
    await hold(casework, KANALBLICK_LOFT)
    // Mei Tanaka (4 to 7 Dec) shares nights with Robert's hold.
    const mei = await hold(casework, KANALBLICK_LOFT, felix, 'rsv-35d51096e409')
    expect(mei.refused?.code).toBe('conflict')
  }))

it('only Central Ops relocates a guest', () =>
  rolledBack(root, async (pg) => {
    const refused = await hold(createCasework({ pg, model: scriptedModel }), KANALBLICK_LOFT, admin())
    expect(refused.refused?.code).toBe('not_allowed')
  }))
