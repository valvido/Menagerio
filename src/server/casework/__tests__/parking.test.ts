import { afterAll, describe, expect, it } from 'vitest'
import type { Actor } from '../../../domain/events/index.ts'
import { scriptedModel } from '../../agent/index.ts'
import { fixedClock } from '../../clock/index.ts'
import { createPg, type Pg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createTimers } from '../../timers/index.ts'
import { createCasework, type Casework } from '../index.ts'
import { ANNA, event, query, said } from './fixtures.ts'

// Process 4: a guest asks for a parking space (S05, S14). The agent checks the
// parking calendar, holds the space and sends the payment link; FinOps marking
// the payment done books it, and only then does the guest learn how to get in.
// Through casework.handle with the scripted agent, against the local database
// (rolled back).
//
// Tim stays in Kanalblick Loft 4.1 from Sun 6 to Tue 8 Dec; the loft comes with
// garage space no. 17 at 15 € a night. Carlos (S05) booked the same space with
// his stay from 28 Nov to 2 Dec. Anna's Lindenhof has no parking of ours, Laura's
// Hofgarten in Vienna (S14) says nothing about parking.

const root = createPg()
afterAll(() => root.end())

const TIM = 'rsv-92fda622ad05'
const CARLOS = 'rsv-7d4f21c4d58c'
const LAURA = 'rsv-0a334b7e3d49'
const LOFT = 'unt-01c572fed84c'
const SPACE = 'Garage space no. 17'
const NADIA = 'b70a98b6b1274b9dba32e5ec'
const finops: Actor = { kind: 'colleague', personId: NADIA, teamId: 'b21db76907404416e650f22c', role: 'finops' }
/** Words only the garage instructions have: they must never reach a guest who has not paid. */
const INSTRUCTIONS = /kitchen drawer|Kanalgasse/

const at = (time: string, day = '28') => `2026-11-${day}T${time}:00+01:00`
const ASK = 'Hi, do you have a parking space for our car?'

const scenario = (fn: (casework: Casework, pg: Pg) => Promise<void>) => () =>
  rolledBack(root, (pg) => fn(createCasework({ pg, model: scriptedModel, workflows: 'off' }), pg))

/** Everything the guest can read: messages, guest lines on the request and emails to their address. */
async function guestSees(pg: Pg, reservationId: string) {
  const [row] = await query<{ texts: string[] }>(
    pg,
    `select array(
       select body from messages where reservation_resource_id = $1 and visibility = 'guest' and author_kind <> 'guest'
       union all
       select e.guest_line from events e join cases c on c.id = e.case_id where c.reservation_resource_id = $1 and e.visibility = 'guest'
       union all
       select n.subject || ' ' || n.body from notifications n
       where n.channel = 'email' and n.to_address = (select doc -> 'guest' ->> 'email' from reservations where resource_id = $1)
     ) as texts`,
    [reservationId],
  )
  return row.texts
}
const lastReply = async (pg: Pg, reservationId: string) =>
  (await query<{ body: string }>(pg, `select body from messages where reservation_resource_id = $1 and author_kind = 'agent' and visibility = 'guest' order by created_at desc limit 1`, [reservationId]))[0]?.body
const holdsOf = (pg: Pg, reservationId: string) =>
  query<{ status: string; space: string; from: string; to: string; amount: number; money_item_id: string | null; reminded: boolean }>(
    pg,
    `select status::text, space, nights_from::text as from, nights_to::text as to, amount_eur::float as amount, money_item_id, reminded_at is not null as reminded
     from parking_holds where reservation_resource_id = $1 order by held_at`,
    [reservationId],
  )
const itemOf = async (pg: Pg, id: string) =>
  (await query<{ kind: string; status: string; amount: number; case_id: string; done_note: string | null }>(pg, `select kind::text, status::text, amount_eur::float as amount, case_id, done_note from money_items where id = $1`, [id]))[0]

/** Tim asks and says yes: the space is held. Answers his case. */
async function timHolds(casework: Casework) {
  const asked = await casework.handle(said(TIM, ASK, at('10:20')))
  await casework.handle(said(TIM, 'Yes please, hold it.', at('10:25')))
  return asked.changed.cases[0]
}

describe('a free garage space', () => {
  it('is offered with the nights and the price, and nothing is held before the guest says yes', scenario(async (casework, pg) => {
    await casework.handle(said(TIM, ASK, at('10:20')))
    expect({ reply: await lastReply(pg, TIM), holds: await holdsOf(pg, TIM) }).toEqual({
      reply: expect.stringMatching(/Garage space no\. 17 is free.*2 nights.*€30.*Shall I hold it\?/),
      holds: [],
    })
  }))

  it('on a yes is held, the payment opens for FinOps on the case, the payment link is emailed, and no garage instructions reach the guest', scenario(async (casework, pg) => {
    const caseId = await timHolds(casework)
    const [hold] = await holdsOf(pg, TIM)
    expect({
      hold,
      item: await itemOf(pg, hold.money_item_id!),
      emails: await query(pg, `select to_address, subject from notifications where case_id = $1 and channel = 'email'`, [caseId]),
      instructions: (await guestSees(pg, TIM)).filter((t) => INSTRUCTIONS.test(t)),
      reply: await lastReply(pg, TIM),
    }).toEqual({
      hold: { status: 'held', space: SPACE, from: '2026-12-06', to: '2026-12-08', amount: 30, money_item_id: expect.stringMatching(/^M-/), reminded: false },
      item: { kind: 'payment', status: 'open', amount: 30, case_id: caseId, done_note: null },
      emails: [{ to_address: 'tim.kruger@mail.example', subject: `Payment link: ${SPACE} · Kanalblick Loft` }],
      instructions: [],
      reply: expect.stringMatching(/held for you until .*payment link for €30/),
    })
  }))

  it('booked once FinOps marks the payment done: the guest gets the garage instructions, the booking the paid extra', scenario(async (casework, pg) => {
    await timHolds(casework)
    const [held] = await holdsOf(pg, TIM)
    const paid = await casework.handle(event(finops, { type: 'money.done', itemId: held.money_item_id }, at('12:00')))
    const [extra] = await query(pg, `select e - 'addedAt' - 'moneyItemId' as e from reservations r, jsonb_array_elements(r.doc #> '{pricing,extras}') e where r.resource_id = $1 and e ->> 'name' = 'Garage space'`, [TIM])
    expect({
      refused: paid.refused,
      status: (await holdsOf(pg, TIM))[0].status,
      reply: await lastReply(pg, TIM),
      accessEmail: (await guestSees(pg, TIM)).filter((t) => t.startsWith('Your garage space') && INSTRUCTIONS.test(t)).length,
      extra,
    }).toEqual({
      refused: undefined,
      status: 'booked',
      reply: expect.stringMatching(/payment is in.*How to get in: .*kitchen drawer/),
      accessEmail: 1,
      extra: { e: { name: 'Garage space', space: SPACE, from: '2026-12-06', to: '2026-12-08', amount: 30, currency: 'EUR', status: 'paid', addedBy: 'agent' } },
    })
  }))

  it('a guest who asks again while it waits for the payment hears it is held, and gets no instructions', scenario(async (casework, pg) => {
    await timHolds(casework)
    await casework.handle(said(TIM, 'How do I get into the parking garage?', at('11:00')))
    expect({ reply: await lastReply(pg, TIM), holds: (await holdsOf(pg, TIM)).length }).toEqual({
      reply: expect.stringMatching(/held for you until .*waiting for the payment link/),
      holds: 1,
    })
    expect((await guestSees(pg, TIM)).filter((t) => INSTRUCTIONS.test(t))).toEqual([])
  }))
})

describe('a hold nobody pays', () => {
  it('gets one reminder from the timers, then is released and its payment closed as not owed', scenario(async (casework, pg) => {
    await timHolds(casework)
    const [held] = await holdsOf(pg, TIM)
    const { remind, expires } = (await query<{ remind: string; expires: string }>(pg, `select remind_at::text as remind, expires_at::text as expires from parking_holds where reservation_resource_id = $1`, [TIM]))[0]
    const clock = fixedClock(remind)
    const timers = createTimers({ pg, casework, clock })
    await timers.tick()
    const reminded = { hold: (await holdsOf(pg, TIM))[0], reply: await lastReply(pg, TIM) }
    clock.set(expires)
    await timers.tick()
    expect({
      reminded,
      released: { hold: (await holdsOf(pg, TIM))[0], reply: await lastReply(pg, TIM), item: await itemOf(pg, held.money_item_id!) },
      instructions: (await guestSees(pg, TIM)).filter((t) => INSTRUCTIONS.test(t)),
    }).toEqual({
      reminded: { hold: expect.objectContaining({ status: 'held', reminded: true }), reply: expect.stringMatching(/^A reminder: .*Please pay the €30/) },
      released: {
        hold: expect.objectContaining({ status: 'released' }),
        reply: expect.stringMatching(/did not arrive in time, so I released the space/),
        item: expect.objectContaining({ status: 'done', done_note: expect.stringMatching(/Not paid in time/) }),
      },
      instructions: [],
    })
  }))

  it('a payment FinOps marks after the release is refused: the space is not booked behind the guest\'s back', scenario(async (casework, pg) => {
    const caseId = await timHolds(casework)
    const [held] = await holdsOf(pg, TIM)
    await pg.transaction((tx) => tx`update parking_holds set remind_at = held_at, expires_at = held_at + interval '1 minute' where reservation_resource_id = ${TIM}`)
    await casework.handle(event({ kind: 'system', source: 'timer' }, { type: 'time.passed', caseId, reason: 'wait_over' }, at('11:00')))
    const late = await casework.handle(event(finops, { type: 'money.done', itemId: held.money_item_id }, at('12:00')))
    expect({ refused: late.refused?.code, status: (await holdsOf(pg, TIM))[0].status }).toEqual({ refused: 'conflict', status: 'released' })
  }))
})

describe('no space for the guest', () => {
  it('a space another stay holds on one of the nights is not offered, and the guest hears where else to park', scenario(async (casework, pg) => {
    const [kase] = await query<{ id: string }>(pg, `insert into cases (reservation_resource_id, title, guest_title, urgency) values ($1, 'Parking', 'Parking', 'low') returning id`, [CARLOS])
    await query(
      pg,
      `insert into parking_holds (reservation_resource_id, unit_resource_id, space, nights_from, nights_to, amount_eur, case_id, held_at, remind_at, expires_at)
       values ($1, $2, $3, '2026-12-07', '2026-12-09', 30, $4, now(), now(), now() + interval '1 day')`,
      [CARLOS, LOFT, SPACE, kase.id],
    )
    await casework.handle(said(TIM, ASK, at('10:20')))
    expect({ reply: await lastReply(pg, TIM), holds: await holdsOf(pg, TIM) }).toEqual({
      reply: expect.stringMatching(/already taken on some of your nights\. The easiest is a public parking garage nearby/),
      holds: [],
    })
  }))

  it('a building without parking of ours: the guest hears the alternative its notes name (Lindenhof: the paid street zone)', scenario(async (casework, pg) => {
    await casework.handle(said(ANNA, ASK, at('10:20')))
    expect({ reply: await lastReply(pg, ANNA), holds: await holdsOf(pg, ANNA) }).toEqual({
      reply: expect.stringMatching(/has no parking space of ours\. What you can do instead: No parking on site\. Street parking with paid zone \(Parkzone 50\)/),
      holds: [],
    })
  }))

  it('S14: Laura asks in Italian, and her building says nothing about parking: she is pointed to a public garage, never a bare no', scenario(async (casework, pg) => {
    await casework.handle(said(LAURA, 'Avete un parcheggio per la nostra auto a noleggio?', at('10:20')))
    expect(await lastReply(pg, LAURA)).toMatch(/Hofgarten Classic 3 has no parking space of ours\. The easiest is a public parking garage nearby/)
  }))
})

describe('a guest who bought the space with the booking', () => {
  it('S05: Carlos asks for the garage and gets the instructions of the space he paid for, with no second hold', scenario(async (casework, pg) => {
    await casework.handle(said(CARLOS, 'Can we book the parking for our car?', at('10:20')))
    expect({ reply: await lastReply(pg, CARLOS), holds: await holdsOf(pg, CARLOS) }).toEqual({
      reply: expect.stringMatching(/booked and paid\. How to get in: Garage space no\. 17\. Remote control is in the kitchen drawer/),
      holds: [],
    })
  }))

  it('the space bought with a booking that is not paid yet: no instructions until it is, and no second hold', scenario(async (casework, pg) => {
    await query(
      pg,
      `update reservations set payment_state = 'awaiting_charge',
         doc = jsonb_set(doc, '{pricing,extras}', '[{"name": "Garage space", "amount": 30, "currency": "EUR"}]'::jsonb, true)
       where resource_id = $1`,
      [TIM],
    )
    await casework.handle(said(TIM, ASK, at('10:20')))
    expect({ reply: await lastReply(pg, TIM), holds: await holdsOf(pg, TIM), instructions: (await guestSees(pg, TIM)).filter((t) => INSTRUCTIONS.test(t)) }).toEqual({
      reply: expect.stringMatching(/already on your booking\. How to get into the garage follows here as soon as your booking is paid/),
      holds: [],
      instructions: [],
    })
  }))

  it('S05: asking for the parking money back is not a parking booking', scenario(async (casework, pg) => {
    await casework.handle(said(CARLOS, 'We never used the garage because of the remote. Can we get the parking money back?', at('11:00', '30')))
    expect(await holdsOf(pg, CARLOS)).toEqual([])
    expect(await query(pg, `select 1 from events e join cases c on c.id = e.case_id where c.reservation_resource_id = $1 and e.kind like 'parking_%'`, [CARLOS])).toEqual([])
  }))
})
