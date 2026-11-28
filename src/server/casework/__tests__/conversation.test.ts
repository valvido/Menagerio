import { afterAll, describe, expect, it } from 'vitest'
import type { CaseOutcome } from '../../../domain/events/index.ts'
import { scriptedModel } from '../../agent/index.ts'
import { createPg, type Pg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createCasework, type Casework } from '../index.ts'
import { admin, guestExperience, ANNA, AYLIN, CAMILLE, event, LENA, PAST_GUEST, query, said, openDrafts } from './fixtures.ts'

// The conversation between guest, agent and Guest Communication, through
// casework.handle against the local database. Each test rolls back.

const root = createPg()
afterAll(() => root.end())

/** Runs a test with casework on a database that is rolled back afterwards. */
const scenario = (fn: (casework: Casework, pg: Pg) => Promise<void>) => () =>
  rolledBack(root, (pg) => fn(createCasework({ pg, model: scriptedModel }), pg))

const empty = (eventId: string): CaseOutcome => ({
  eventId,
  repeated: false,
  replies: [],
  drafts: [],
  changed: { cases: [], jobs: [] },
  handedToPerson: [],
})

const messagesOf = (pg: Pg, caseId: string) =>
  query<{ author_kind: string; author_name: string | null; visibility: string; body: string; draft_status: string | null }>(
    pg,
    `select author_kind, author_name, visibility, body, draft_status from messages where case_id = $1 order by created_at`,
    [caseId],
  )

const caseRow = async (pg: Pg, caseId: string) =>
  (
    await query<{ status: string; taken_over_by_id: string | null; needs_you_reason: string | null }>(
      pg,
      `select status, taken_over_by_id, needs_you_reason from cases where id = $1`,
      [caseId],
    )
  )[0]

/** Anna's first message, which opens her case. */
async function annaOpens(casework: Casework) {
  const outcome = await casework.handle(said(ANNA, 'The heating is off and it is freezing.'))
  return outcome.changed.cases[0]
}

/** Puts the case in Needs you, as the agent will when the guest asks for a person. */
const needsYou = (pg: Pg, caseId: string) =>
  query(pg, `update cases set status = 'needs_you', needs_you_reason = 'guest_asked', handover_note = 'Guest asked for a person.' where id = $1`, [caseId])

/** An open agent draft on the case, as the agent writes one for a colleague. */
const draftOn = async (pg: Pg, caseId: string, reservationId = ANNA) =>
  (
    await query<{ id: string }>(
      pg,
      `insert into messages (reservation_resource_id, case_id, author_kind, visibility, body, draft_status, created_at)
       values ($1, $2, 'agent', 'internal', 'The technician comes at 19:15.', 'open', '2026-11-28T10:19:00+01:00') returning id::text`,
      // created_at: before the events of the test, which start at 10:20
      [reservationId, caseId],
    )
  )[0].id

describe('a guest writes', () => {
  it(
    'the first message about a problem opens a case, and the agent answers the guest',
    scenario(async (casework, pg) => {
      const e = said(ANNA, 'The heating is off and it is freezing.')
      const outcome = await casework.handle(e)
      const caseId = outcome.changed.cases[0]

      expect(outcome).toEqual({
        ...empty(e.id),
        replies: [{ reservationId: ANNA, caseId, text: expect.any(String) }],
        changed: { cases: [caseId], jobs: [expect.stringMatching(/^J-/)] },
      })
      expect(caseId).toMatch(/^C-\d+$/)
      expect(await messagesOf(pg, caseId)).toEqual([
        { author_kind: 'guest', author_name: null, visibility: 'guest', body: 'The heating is off and it is freezing.', draft_status: null },
        { author_kind: 'agent', author_name: null, visibility: 'guest', body: outcome.replies[0].text, draft_status: null },
      ])
    }),
  )

  it(
    'a second message joins the open case',
    scenario(async (casework) => {
      const caseId = await annaOpens(casework)
      const outcome = await casework.handle(said(ANNA, 'Any news? It is getting colder.'))
      expect(outcome.changed.cases).toEqual([caseId])
    }),
  )

  it(
    'messages keep their order when events carry the same time, as under a frozen clock',
    scenario(async (casework, pg) => {
      const at = '2026-11-28T10:00:00+01:00'
      const caseId = (await casework.handle(said(ANNA, 'The heating is off.', at))).changed.cases[0]
      await casework.handle(said(ANNA, 'Any news?', at))
      expect((await messagesOf(pg, caseId)).map((m) => m.body)).toEqual([
        'The heating is off.',
        expect.any(String),
        'Any news?',
        expect.any(String),
      ])
    }),
  )

  it(
    'the same event sent twice is handled once and answers the stored outcome',
    scenario(async (casework, pg) => {
      const e = said(ANNA, 'The heating is off.')
      const first = await casework.handle(e)
      const again = await casework.handle(e)
      expect(again).toEqual({ ...first, repeated: true })
      expect(await messagesOf(pg, first.changed.cases[0])).toHaveLength(2)
    }),
  )

  it(
    'another sender reusing the same event id is neither blocked nor answered the first outcome',
    scenario(async (casework) => {
      const anna = said(ANNA, 'The heating is off.')
      await casework.handle(anna)
      const camille = { ...said(CAMILLE, 'No heating here either.'), id: anna.id }
      const outcome = await casework.handle(camille)
      expect(outcome.repeated).toBe(false)
      expect(outcome.replies[0].reservationId).toBe(CAMILLE)
    }),
  )

  it(
    'a guest whose stay is over is refused, and nothing is stored',
    scenario(async (casework, pg) => {
      const e = said(PAST_GUEST, 'Hello?')
      expect(await casework.handle(e)).toEqual({ ...empty(e.id), refused: { code: 'not_allowed', reason: expect.any(String) } })
      expect(await query(pg, `select 1 from messages where reservation_resource_id = $1`, [PAST_GUEST])).toEqual([])
    }),
  )

  it(
    'while a colleague holds the conversation, the agent drafts for them instead of answering the guest',
    scenario(async (casework, pg) => {
      const caseId = await annaOpens(casework)
      await casework.handle(event(admin(), { type: 'staff.tookOver', caseId }))
      const outcome = await casework.handle(said(ANNA, 'Hello?'))
      expect({ replies: outcome.replies, drafts: outcome.drafts }).toEqual({ replies: [], drafts: [] }) // drafts are not for the guest
      expect(await openDrafts(pg, caseId)).toHaveLength(1)
      expect((await messagesOf(pg, caseId)).at(-1)).toMatchObject({ author_kind: 'agent', visibility: 'internal', draft_status: 'open' })
    }),
  )

  it(
    'a guest whose case waits for a person still gets answers until a colleague takes over',
    scenario(async (casework, pg) => {
      const caseId = await annaOpens(casework)
      await needsYou(pg, caseId)
      const outcome = await casework.handle(said(ANNA, 'Hello?'))
      expect({ replies: outcome.replies.length, drafts: (await openDrafts(pg, caseId)).length, case: await caseRow(pg, caseId) }).toEqual({
        replies: 1,
        drafts: 0,
        case: { status: 'needs_you', taken_over_by_id: null, needs_you_reason: 'guest_asked' }, // still in Needs you for Guest Communication
      })
      expect((await messagesOf(pg, caseId)).at(-1)).toMatchObject({ author_kind: 'agent', visibility: 'guest', draft_status: null })
    }),
  )

  it(
    'a guest who asks for a person again while waiting is answered, and the case is not handed over twice',
    scenario(async (casework, pg) => {
      const caseId = await annaOpens(casework)
      const first = await casework.handle(said(ANNA, 'I want to talk to a person please.'))
      const again = await casework.handle(said(ANNA, 'Can I talk to a person?'))
      expect({ first: first.replies.length, again: again.replies.length, drafts: (await openDrafts(pg, caseId)).length }).toEqual({
        first: 1,
        again: 1,
        drafts: 1, // the one first message for the colleague, from the handover
      })
    }),
  )

  it(
    'each new guest message while a colleague holds the conversation leaves one open draft, the latest, not a pile of them',
    scenario(async (casework, pg) => {
      const caseId = await annaOpens(casework)
      await casework.handle(event(admin(), { type: 'staff.tookOver', caseId }))
      await casework.handle(said(ANNA, 'Hello?'))
      await casework.handle(said(ANNA, 'Our son has a runny nose now. Can you book us a hotel for tonight?'))
      const drafts = await query<{ draft_status: string }>(pg, `select draft_status::text from messages where case_id = $1 and draft_status is not null order by created_at`, [caseId])
      expect(drafts.map((d) => d.draft_status)).toEqual(['dismissed', 'open'])
    }),
  )

  it(
    'a message after the case was resolved opens a new case',
    scenario(async (casework) => {
      const caseId = await annaOpens(casework)
      await casework.handle(event(admin(), { type: 'staff.resolved', caseId, reason: 'Guest left' }))
      const outcome = await casework.handle(said(ANNA, 'Now there is no hot water.'))
      expect(outcome.changed.cases).toEqual([expect.not.stringMatching(caseId)])
    }),
  )
})

describe('Guest Communication takes over', () => {
  it(
    'taking over a case in Needs you clears it and the colleague holds the conversation',
    scenario(async (casework, pg) => {
      const caseId = await annaOpens(casework)
      await needsYou(pg, caseId)
      const e = event(admin(), { type: 'staff.tookOver', caseId })
      expect(await casework.handle(e)).toEqual({ ...empty(e.id), changed: { cases: [caseId], jobs: [] } })
      expect(await caseRow(pg, caseId)).toEqual({ status: 'in_progress', taken_over_by_id: AYLIN, needs_you_reason: null })
    }),
  )

  it(
    'a second colleague can take the conversation over from the first',
    scenario(async (casework, pg) => {
      const caseId = await annaOpens(casework)
      await casework.handle(event(admin(), { type: 'staff.tookOver', caseId }))
      await casework.handle(event(admin(LENA), { type: 'staff.tookOver', caseId }))
      expect((await caseRow(pg, caseId)).taken_over_by_id).toBe(LENA)
    }),
  )

  it(
    'writing to the guest takes the conversation over, and the guest sees the colleague by first name',
    scenario(async (casework, pg) => {
      const caseId = await annaOpens(casework)
      await casework.handle(event(admin(), { type: 'staff.said', caseId, text: 'Hi Anna, Aylin here.' }))
      expect((await caseRow(pg, caseId)).taken_over_by_id).toBe(AYLIN)
      expect((await messagesOf(pg, caseId)).at(-1)).toEqual({
        author_kind: 'colleague',
        author_name: 'Aylin',
        visibility: 'guest',
        body: 'Hi Anna, Aylin here.',
        draft_status: null,
      })
    }),
  )

  it(
    'handing back gives the conversation to the agent, which answers again',
    scenario(async (casework, pg) => {
      const caseId = await annaOpens(casework)
      await casework.handle(event(admin(), { type: 'staff.tookOver', caseId }))
      await casework.handle(event(admin(), { type: 'staff.handedBack', caseId }))
      expect((await caseRow(pg, caseId)).taken_over_by_id).toBeNull()
      expect((await casework.handle(said(ANNA, 'Any news?'))).replies).toHaveLength(1)
    }),
  )

  it.each([
    ['handing back while the agent holds it', 'staff.handedBack', 'conflict'],
    ['taking over a case that does not exist', 'staff.tookOver', 'not_found'],
  ])(
    '%s is refused',
    (_, type, code) =>
      scenario(async (casework) => {
        const caseId = type === 'staff.tookOver' ? 'C-1' : await annaOpens(casework)
        const outcome = await casework.handle(event(admin(), { type, caseId }))
        expect(outcome.refused?.code).toBe(code)
      })(),
  )

  it(
    'a resolved case cannot be taken over',
    scenario(async (casework) => {
      const caseId = await annaOpens(casework)
      await casework.handle(event(admin(), { type: 'staff.resolved', caseId, reason: 'Guest left' }))
      expect((await casework.handle(event(admin(), { type: 'staff.tookOver', caseId }))).refused?.code).toBe('conflict')
    }),
  )
  it(
    'only Guest Communication talks to the guest: Guest Experience cannot take over, reply or send a draft',
    scenario(async (casework, pg) => {
      const caseId = await annaOpens(casework)
      await needsYou(pg, caseId)
      for (const body of [
        { type: 'staff.tookOver', caseId },
        { type: 'staff.said', caseId, text: 'Hello from Guest Experience' },
        { type: 'staff.handedBack', caseId },
      ]) {
        const e = event(guestExperience(), body)
        expect(await casework.handle(e)).toEqual({ ...empty(e.id), refused: { code: 'not_allowed', reason: expect.any(String) } })
      }
      expect((await caseRow(pg, caseId)).taken_over_by_id).toBeNull()
    }),
  )
})

describe('agent drafts', () => {
  it(
    'sending an edited draft sends the edit to the guest and keeps the draft on record as sent',
    scenario(async (casework, pg) => {
      const caseId = await annaOpens(casework)
      const draftId = await draftOn(pg, caseId)
      await casework.handle(
        event(admin(), { type: 'draft.sent', caseId, draftId, edited: 'Hi Anna, the technician comes at 19:15.' }),
      )
      const messages = await messagesOf(pg, caseId)
      expect(messages.filter((m) => m.body.includes('19:15'))).toEqual([
        { author_kind: 'agent', author_name: null, visibility: 'internal', body: 'The technician comes at 19:15.', draft_status: 'sent' },
        { author_kind: 'colleague', author_name: 'Aylin', visibility: 'guest', body: 'Hi Anna, the technician comes at 19:15.', draft_status: null },
      ])
      expect((await caseRow(pg, caseId)).taken_over_by_id).toBe(AYLIN)
    }),
  )

  it(
    'a draft is sent only once',
    scenario(async (casework, pg) => {
      const caseId = await annaOpens(casework)
      const draftId = await draftOn(pg, caseId)
      await casework.handle(event(admin(), { type: 'draft.sent', caseId, draftId }))
      expect((await casework.handle(event(admin(), { type: 'draft.sent', caseId, draftId }))).refused?.code).toBe('conflict')
    }),
  )

  it(
    'a dismissed draft cannot be sent',
    scenario(async (casework, pg) => {
      const caseId = await annaOpens(casework)
      const draftId = await draftOn(pg, caseId)
      await casework.handle(event(admin(), { type: 'draft.dismissed', caseId, draftId }))
      expect((await casework.handle(event(admin(), { type: 'draft.sent', caseId, draftId }))).refused?.code).toBe('conflict')
    }),
  )

  it(
    "a draft from another guest's case is not found, and nothing reaches the guest",
    scenario(async (casework, pg) => {
      const annaCase = await annaOpens(casework)
      const camilleCase = (await casework.handle(said(CAMILLE, 'No heating.'))).changed.cases[0]
      const draftId = await draftOn(pg, camilleCase, CAMILLE)
      const outcome = await casework.handle(event(admin(), { type: 'draft.sent', caseId: annaCase, draftId }))
      expect(outcome.refused?.code).toBe('not_found')
      expect(await messagesOf(pg, annaCase)).toHaveLength(2)
    }),
  )
})

describe('closing a case', () => {
  it(
    'a colleague closes a case with a reason, and the guest sees it is closed',
    scenario(async (casework, pg) => {
      const caseId = await annaOpens(casework)
      await casework.handle(event(admin(), { type: 'staff.resolved', caseId, reason: 'Guest checked out' }))
      expect((await caseRow(pg, caseId)).status).toBe('resolved')
      expect(
        await query(pg, `select kind, why, guest_line from events where case_id = $1 and kind = 'case_resolved' order by id`, [caseId]),
      ).toEqual([
        { kind: 'case_resolved', why: 'Guest checked out', guest_line: null },
        { kind: 'case_resolved', why: null, guest_line: 'Your request is closed.' },
      ])
    }),
  )
})

