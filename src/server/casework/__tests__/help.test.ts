import { afterAll, describe, expect, it } from 'vitest'
import { scriptedModel } from '../../agent/index.ts'
import { createPg, type Pg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createCasework, type Casework } from '../index.ts'
import { admin, ANNA, DANIEL, event, PAST_GUEST, query, said } from './fixtures.ts'

// "Can't get in?": help.requested through casework.handle against the local
// database. Each test rolls back.

const root = createPg()
afterAll(() => root.end())

const scenario = (fn: (casework: Casework, pg: Pg) => Promise<void>) => () =>
  rolledBack(root, (pg) => fn(createCasework({ pg, model: scriptedModel }), pg))

const HELPDESK = { kind: 'system', source: 'helpdesk' } as const

const help = (body: Record<string, unknown>) =>
  event(HELPDESK, { type: 'help.requested', problem: 'The door code does not work and I am outside.', given: {}, ...body })

const caseOf = async (pg: Pg, caseId: string) =>
  (
    await query<{ reservation_resource_id: string | null; status: string; needs_you_reason: string | null; urgency: string }>(
      pg,
      `select reservation_resource_id, status, needs_you_reason, urgency from cases where id = $1`,
      [caseId],
    )
  )[0]

const kindsOf = async (pg: Pg, caseId: string) =>
  (await query<{ kind: string; visibility: string }>(pg, `select kind, visibility from events where case_id = $1 order by occurred_at, id`, [caseId])).map(
    (e) => `${e.kind}:${e.visibility}`,
  )

const signInFlag = async (pg: Pg, caseId: string) =>
  (await query<{ summary: string; why: string; data: unknown }>(pg, `select summary, why, data from events where case_id = $1 and kind = 'sign_in_trouble'`, [caseId]))[0]

describe('a verified guest asks for help from the sign-in page', () => {
  it(
    'their problem opens a case in their chat, the agent answers, and Guest Communication sees they could not sign in',
    scenario(async (casework, pg) => {
      // Daniel's chat may already hold messages (the e2e run, the dev app): only the ones this request adds count.
      const earlier = (await query<{ id: string }>(pg, `select id::text from messages where reservation_resource_id = $1`, [DANIEL])).map((m) => m.id)
      const outcome = await casework.handle(
        help({ reservationId: DANIEL, signIn: 'matches', given: { lastName: 'Okafor', bookingCode: '5173388875' } }),
      )
      const caseId = outcome.changed.cases[0]
      const messages = await query<{ author_kind: string; body: string; case_id: string }>(
        pg,
        `select author_kind, body, case_id from messages where reservation_resource_id = $1 and not (id::text = any($2)) order by created_at`,
        [DANIEL, earlier],
      )
      expect({
        kase: await caseOf(pg, caseId),
        first: messages[0],
        agentAnswered: messages.some((m) => m.author_kind === 'agent'),
        flag: (await kindsOf(pg, caseId)).includes('sign_in_trouble:internal'),
        replies: outcome.replies.length > 0,
      }).toEqual({
        // What happens next is the agent's call, as for any guest message (here a Playbook rule hands a door problem on).
        kase: expect.objectContaining({ reservation_resource_id: DANIEL }),
        first: { author_kind: 'guest', body: 'The door code does not work and I am outside.', case_id: caseId },
        agentAnswered: true,
        flag: true,
        replies: true,
      })
    }),
  )

  it(
    'joins the guest’s open case instead of opening a second one',
    scenario(async (casework, pg) => {
      const open = (await casework.handle(said(ANNA, 'The heating is off and it is freezing.'))).changed.cases[0]
      const outcome = await casework.handle(help({ reservationId: ANNA, signIn: 'matches', given: { lastName: 'Zimmermann' } }))
      const cases = await query(pg, `select id from cases where reservation_resource_id = $1 and status <> 'resolved'`, [ANNA])
      expect({ caseId: outcome.changed.cases[0], open: cases.length }).toEqual({ caseId: open, open: 1 })
    }),
  )

  it(
    'the agent opens the case as for any message: a door problem is urgent, and the flag lands on that case',
    scenario(async (casework, pg) => {
      const outcome = await casework.handle(help({ reservationId: DANIEL, signIn: 'matches' }))
      const cases = await query<{ id: string; urgency: string }>(pg, `select id, urgency from cases where reservation_resource_id = $1 and status <> 'resolved'`, [DANIEL])
      expect({ cases, flagged: Boolean(await signInFlag(pg, cases[0].id)), changed: outcome.changed.cases.includes(cases[0].id) }).toEqual({
        cases: [{ id: cases[0].id, urgency: 'urgent' }],
        flagged: true,
        changed: true,
      })
    }),
  )

  it(
    'a case waiting on the guest is back in progress, as when the guest writes in the app',
    scenario(async (casework, pg) => {
      const caseId = (await casework.handle(said(ANNA, 'The heating is off and it is freezing.'))).changed.cases[0]
      await query(pg, `update cases set status = 'waiting_on_guest', needs_you_reason = null, handover_note = null, taken_over_by_id = null, taken_over_at = null where id = $1`, [caseId])
      await casework.handle(help({ reservationId: ANNA, signIn: 'matches', problem: 'Still cold, and I could not sign in.' }))
      expect((await caseOf(pg, caseId)).status).not.toBe('waiting_on_guest')
    }),
  )

  it(
    'is refused for a stay that is over',
    scenario(async (casework) => {
      const outcome = await casework.handle(help({ reservationId: PAST_GUEST, signIn: 'matches' }))
      expect(outcome.refused?.code).toBe('not_allowed')
    }),
  )
})

describe('an unverified contact asks for help', () => {
  it(
    'goes straight to a person: a high urgency Needs you case without a reservation, with why sign-in failed',
    scenario(async (casework, pg) => {
      const outcome = await casework.handle(
        help({
          signIn: 'name_differs',
          nearReservationId: DANIEL,
          given: { lastName: 'Okafur', bookingCode: '5173388875', contact: '+49 151 2345678' },
        }),
      )
      const caseId = outcome.changed.cases[0]
      const note = (await query<{ handover_note: string }>(pg, `select handover_note from cases where id = $1`, [caseId]))[0].handover_note
      expect({
        kase: await caseOf(pg, caseId),
        handedToPerson: outcome.handedToPerson,
        replies: outcome.replies,
        events: await kindsOf(pg, caseId),
        flag: await signInFlag(pg, caseId),
        noteNamesContactAndBooking: note.includes('+49 151 2345678') && note.includes(DANIEL),
      }).toEqual({
        kase: { reservation_resource_id: null, status: 'needs_you', needs_you_reason: 'unverified_contact', urgency: 'high' },
        handedToPerson: [{ caseId, reason: 'unverified_contact' }],
        replies: [],
        events: ['case_opened:internal', 'sign_in_trouble:internal', 'needs_you:internal'],
        flag: {
          summary: expect.any(String),
          why: expect.any(String),
          data: { signIn: 'name_differs', nearReservationId: DANIEL, given: { lastName: 'Okafur', bookingCode: '5173388875', contact: '+49 151 2345678' } },
        },
        noteNamesContactAndBooking: true,
      })
    }),
  )

  it(
    'a colleague can take it over, but cannot write to it: there is no chat to write in',
    scenario(async (casework) => {
      const caseId = (await casework.handle(help({ signIn: 'code_not_found', given: { contact: 'a@b.de' } }))).changed.cases[0]
      const took = await casework.handle(event(admin(), { type: 'staff.tookOver', caseId }))
      const wrote = await casework.handle(event(admin(), { type: 'staff.said', caseId, text: 'Hello?' }))
      expect({ took: took.refused, wrote: wrote.refused?.code }).toEqual({ took: undefined, wrote: 'conflict' })
    }),
  )

  it(
    'a repeated request opens one case',
    scenario(async (casework, pg) => {
      // Cases without a booking may exist already (the e2e run, the dev app): count what this request adds.
      const casesWithoutBooking = async () => (await query<{ n: number }>(pg, `select count(*)::int as n from cases where reservation_resource_id is null`))[0].n
      const before = await casesWithoutBooking()
      const once = help({ signIn: 'no_booking_code', given: { contact: 'a@b.de' } })
      await casework.handle(once)
      const again = await casework.handle(once)
      expect({ repeated: again.repeated, cases: (await casesWithoutBooking()) - before }).toEqual({ repeated: true, cases: 1 })
    }),
  )
})
