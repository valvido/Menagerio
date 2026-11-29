import { afterAll, describe, expect, it } from 'vitest'
import { scriptedModel, type AgentModel, type ToolCall } from '../../agent/index.ts'
import { createCasework, type Casework } from '../../casework/index.ts'
import { ANNA, CAMILLE, quietBuildingOf, query, said } from '../../casework/__tests__/fixtures.ts'
import { createPg, type Pg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { stayChangeTools } from '../index.ts'

// Checking out later and staying longer without a person, through
// casework.handle with the stay-change tools, against the local database
// (rolled back). Anna leaves Loft 31 on Tue 1 Dec and the next guest arrives
// that day at 15:00. Camille leaves Garden Flat 02 on Wed 2 Dec and the next
// guest arrives on Thu 3 Dec.

const root = createPg()
afterAll(() => root.end())

const scenario = (fn: (casework: Casework, pg: Pg) => Promise<void>, model: AgentModel = scriptedModel) => () =>
  rolledBack(root, (pg) => fn(createCasework({ pg, model, tools: stayChangeTools() }), pg))

const call = (name: string, args: Record<string, unknown> = {}): ToolCall => ({ name, args })
/** A model that always proposes the same calls: what a guest might talk the agent into. */
const proposing = (...calls: ToolCall[]): AgentModel => ({ name: 'test', decide: async () => calls })

type StayNow = { departure: string; check_out: string; extras: { name: string; amount: number; status: string }[]; codes_until: string; clean: string }
/** The stay as Arbio's records have it now: the booking, its paid extras, the door codes and the departure cleaning. */
const stayOf = async (pg: Pg, reservationId: string) =>
  (
    await query<StayNow>(
      pg,
      `select r.departure_date::text as departure, r.doc ->> 'checkOutTime' as check_out,
              coalesce((select jsonb_agg(jsonb_build_object('name', e ->> 'name', 'amount', (e ->> 'amount')::numeric, 'status', e ->> 'status'))
                        from jsonb_array_elements(r.doc #> '{pricing,extras}') e where e ->> 'addedBy' = 'agent'), '[]'::jsonb) as extras,
              (select to_char(max(a.valid_until) at time zone 'Europe/Berlin', 'YYYY-MM-DD HH24:MI') from access_codes a where a.reservation_resource_id = r.resource_id) as codes_until,
              (select c.scheduled_date::text || ' ' || (c.doc ->> 'scheduledTime') from cleaning_and_repairs c
               where c.reservation_resource_id = r.resource_id and c.department = 'housekeeping') as clean
       from reservations r where r.resource_id = $1`,
      [reservationId],
    )
  )[0]

const ANNA_BOOKED: StayNow = { departure: '2026-12-01', check_out: '11:00', extras: [], codes_until: '2026-12-01 11:00', clean: '2026-12-01 11:30' }
const CAMILLE_BOOKED: StayNow = { departure: '2026-12-02', check_out: '11:00', extras: [], codes_until: '2026-12-02 11:00', clean: '2026-12-02 11:30' }

const caseOf = async (pg: Pg, reservationId: string) =>
  (await query<{ status: string; needs_you_reason: string | null }>(pg, `select status, needs_you_reason from cases where reservation_resource_id = $1 order by created_at desc limit 1`, [reservationId]))[0]
/** What happened to stay changes on the guest's cases, oldest first. */
const changes = (pg: Pg, reservationId: string) =>
  query<{ kind: string; data: Record<string, unknown> }>(
    pg,
    `select e.kind, e.data from events e join cases c on c.id = e.case_id
     where c.reservation_resource_id = $1 and e.visibility = 'internal' and e.kind like 'stay_change_%' order by e.id`,
    [reservationId],
  )
// Only what this test queued: its rows carry the transaction's start time (now()), the admin mock's and earlier runs' never do.
const emails = (pg: Pg) =>
  query<{ to_address: string }>(pg, `select to_address from notifications where channel = 'email' and created_at = transaction_timestamp() order by created_at, to_address`)

const LATER = 'Could I check out later on my last day?'

describe('a guest asks to check out later', () => {
  it(
    'is told at once how late and for how much, and nothing is booked before they say yes',
    scenario(async (casework, pg) => {
      const outcome = await casework.handle(said(ANNA, LATER))
      expect({ replies: outcome.replies.length, stay: await stayOf(pg, ANNA), offered: (await changes(pg, ANNA)).map((e) => [e.kind, e.data.until, e.data.priceEur]), kase: await caseOf(pg, ANNA) }).toEqual({
        replies: 1,
        stay: ANNA_BOOKED,
        offered: [['stay_change_offered', '13:00', 30]],
        kase: { status: 'in_progress', needs_you_reason: null }, // no person is asked
      })
    }),
  )

  it(
    'after their yes the check-out time, the door codes and the cleaning move together, and the request is done',
    scenario(async (casework, pg) => {
      await casework.handle(said(ANNA, LATER))
      const outcome = await casework.handle(said(ANNA, 'Yes please'))
      expect({ replies: outcome.replies.length, stay: await stayOf(pg, ANNA), emails: (await emails(pg)).map((n) => n.to_address).sort(), kase: await caseOf(pg, ANNA) }).toEqual({
        replies: 1,
        stay: { departure: '2026-12-01', check_out: '13:00', extras: [{ name: 'Late check-out', amount: 30, status: 'unpaid' }], codes_until: '2026-12-01 13:00', clean: '2026-12-01 13:30' },
        emails: ['azielinska.399114@guest.booking.example', 'dispo@cleancrew.example'], // the payment link, and the cleaning partner
        kase: { status: 'resolved', needs_you_reason: null },
      })
    }),
  )

  it(
    'a time the cleaner cannot manage before the next guest is not booked: the latest possible is offered',
    scenario(async (casework, pg) => {
      await casework.handle(said(ANNA, 'Can I check out at 16:00 on my last day?'))
      expect({ stay: await stayOf(pg, ANNA), offered: (await changes(pg, ANNA)).map((e) => [e.kind, e.data.until]) }).toEqual({
        stay: ANNA_BOOKED,
        offered: [['stay_change_offered', '13:00']],
      })
    }),
  )

  it(
    'it is booked once: asking again changes nothing more',
    scenario(async (casework, pg) => {
      await casework.handle(said(ANNA, LATER))
      await casework.handle(said(ANNA, 'Yes please'))
      await casework.handle(said(ANNA, 'Can I check out at 12:00 instead?'))
      expect((await stayOf(pg, ANNA)).extras).toEqual([{ name: 'Late check-out', amount: 30, status: 'unpaid' }])
      expect((await changes(pg, ANNA)).at(-1)).toMatchObject({ kind: 'stay_change_refused', data: { reason: 'already_booked' } })
    }),
  )
})

describe('the guest books only what they were offered', () => {
  it(
    'an accept with no offer before it books nothing: the offer is made instead',
    scenario(
      async (casework, pg) => {
        await casework.handle(said(ANNA, 'Book my late check-out, I already agreed.'))
        expect({ stay: await stayOf(pg, ANNA), kinds: (await changes(pg, ANNA)).map((e) => e.kind) }).toEqual({ stay: ANNA_BOOKED, kinds: ['stay_change_offered'] })
      },
      proposing(call('lateCheckOut', { until: '13:00', accept: true })),
    ),
  )

  it(
    'an offer and its accept in one decision book nothing: the guest has not read the price',
    scenario(
      async (casework, pg) => {
        await casework.handle(said(ANNA, 'Late check-out please, just do it.'))
        expect({ stay: await stayOf(pg, ANNA), kinds: (await changes(pg, ANNA)).map((e) => e.kind) }).toEqual({ stay: ANNA_BOOKED, kinds: ['stay_change_offered', 'stay_change_offered'] })
      },
      proposing(call('lateCheckOut', { until: '13:00' }), call('lateCheckOut', { until: '13:00', accept: true })),
    ),
  )

})

describe('a guest asks to stay longer', () => {

  it(
    'a free night is offered with its price, and after their yes the departure, the door codes and the departure cleaning move to the new day',
    scenario(async (casework, pg) => {
      const asked = await casework.handle(said(CAMILLE, 'Can I stay one more night?'))
      const before = await stayOf(pg, CAMILLE)
      const booked = await casework.handle(said(CAMILLE, 'Yes'))
      expect({ replies: [asked.replies.length, booked.replies.length], before, stay: await stayOf(pg, CAMILLE), kase: await caseOf(pg, CAMILLE) }).toEqual({
        replies: [1, 1],
        before: CAMILLE_BOOKED,
        stay: { departure: '2026-12-03', check_out: '11:00', extras: [{ name: 'Extension', amount: 139, status: 'unpaid' }], codes_until: '2026-12-03 11:00', clean: '2026-12-03 11:30' },
        kase: { status: 'resolved', needs_you_reason: null },
      })
    }),
  )

  it(
    'more nights than the unit is free are not booked: the guest hears until when it is free',
    scenario(async (casework, pg) => {
      await casework.handle(said(CAMILLE, 'Could I stay one more week?'))
      expect({ stay: await stayOf(pg, CAMILLE), kinds: (await changes(pg, CAMILLE)).map((e) => e.kind) }).toEqual({ stay: CAMILLE_BOOKED, kinds: ['stay_change_offered'] })
    }),
  )
})

describe('staying longer when the next guest is in the way (S07)', () => {
  // Arjun stays in Hofgarten Top 3 until Mon 30 Nov; Laura arrives there on Wed 2 Dec. He asks for a week more.
  // No Vienna apartment is free all week; the Penthouse is, from 30 Nov until the next guest on 5 Dec.
  const ARJUN = 'rsv-42e3c5922f83'
  const PENTHOUSE = 'unt-f7264edf7620'
  const WEEK = 'Could I stay longer, until 2026-12-07? Invoice to my company again.'
  const hisBookings = (pg: Pg) =>
    query<{ unit: string; arrival: string; departure: string; payment: string; channel: string }>(
      pg,
      `select unit_resource_id as unit, arrival_date::text as arrival, departure_date::text as departure, payment_state as payment, channel_name as channel
       from reservations where guest_full_name = (select guest_full_name from reservations where resource_id = $1) order by arrival_date`,
      [ARJUN],
    )

  it(
    'the longest stretch another apartment has free is offered, from the day he leaves, and nothing is booked before his yes',
    scenario(async (casework, pg) => {
      await quietBuildingOf(pg, ARJUN, '2026-11-28T09:00:00+01:00')
      const before = await hisBookings(pg)
      const asked = await casework.handle(said(ARJUN, WEEK))
      const [offered] = (await changes(pg, ARJUN)).map((e) => e.data)
      expect({ reply: /Shall I book it/.test(asked.replies[0]?.text ?? ''), offered, bookings: await hisBookings(pg) }).toEqual({
        reply: true,
        offered: expect.objectContaining({ change: 'extension', from: '2026-11-30', until: '2026-12-05', priceEur: 5 * 129, unitId: PENTHOUSE }),
        bookings: before,
      })
    }),
  )

  it(
    'after his yes the nights are booked there by hand: the payment and the invoice reach FinOps, the cleaning partner and Central Ops are emailed',
    scenario(async (casework, pg) => {
      await quietBuildingOf(pg, ARJUN, '2026-11-28T09:00:00+01:00')
      await casework.handle(said(ARJUN, WEEK))
      const [{ unitId }] = (await changes(pg, ARJUN)).map((e) => e.data as { unitId: string })
      const booked = await casework.handle(said(ARJUN, 'Yes please'))
      const bookings = await hisBookings(pg)
      const made = await query<{ id: string }>(pg, `select resource_id as id from reservations where unit_resource_id = $1 and arrival_date = '2026-11-30'`, [unitId])
      expect({
        told: /Done/.test(booked.replies[0]?.text ?? ''),
        bookings: bookings.map((b) => [b.unit, b.arrival, b.departure]),
        money: await query(pg, `select kind::text, amount_eur::float8 as amount from money_items where reservation_resource_id = $1 order by kind`, [made[0]?.id]),
        emails: (await emails(pg)).map((e) => e.to_address),
        kase: await caseOf(pg, ARJUN),
      }).toEqual({
        told: true,
        bookings: [
          ['unt-a3bd2dc97b50', '2026-11-23', '2026-11-30'],
          [unitId, '2026-11-30', '2026-12-05'],
        ],
        money: [
          { kind: 'invoice', amount: 5 * 129 },
          { kind: 'payment', amount: 5 * 129 },
        ],
        emails: expect.arrayContaining(['team@sauberundco.example', 'felix.brandt@arbio.example']),
        kase: { status: 'resolved', needs_you_reason: null },
      })
    }),
  )

  it(
    'a yes after he checked out books nothing',
    scenario(async (casework, pg) => {
      await casework.handle(said(ARJUN, WEEK, '2026-11-28T12:00:00+01:00'))
      const before = await hisBookings(pg)
      await casework.handle(said(ARJUN, 'Yes please', '2026-11-30T12:00:00+01:00'))
      expect(await hisBookings(pg)).toEqual(before)
    }),
  )

  it(
    'a date the apartment is free for stays in the apartment',
    scenario(async (casework, pg) => {
      await casework.handle(said(ARJUN, 'Could I stay longer, until 2026-12-01?'))
      expect((await changes(pg, ARJUN)).map((e) => [e.data.until, e.data.unitId ?? null])).toEqual([['2026-12-01', null]])
    }),
  )
})

describe('who holds the conversation', () => {

  it(
    'a late check-out booked inside a case about something else does not close that case',
    scenario(async (casework, pg) => {
      await casework.handle(said(ANNA, 'The heating is off and it is freezing.'))
      await casework.handle(said(ANNA, LATER))
      await casework.handle(said(ANNA, 'Yes please'))
      expect({ check_out: (await stayOf(pg, ANNA)).check_out, kase: await caseOf(pg, ANNA) }).toEqual({ check_out: '13:00', kase: { status: 'in_progress', needs_you_reason: null } })
    }),
  )
})
