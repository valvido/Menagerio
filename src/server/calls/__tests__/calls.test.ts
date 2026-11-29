import { afterAll, describe, expect, it } from 'vitest'
import type { Actor, CaseEvent } from '../../../domain/events/index.ts'
import { scriptedModel } from '../../agent/index.ts'
import { admin, ANNA, AYLIN, guestExperience, KOWALCZYK, query } from '../../casework/__tests__/fixtures.ts'
import { createCasework } from '../../casework/index.ts'
import { fixedClock } from '../../clock/index.ts'
import { ANNA_CALL, phrasebookLanguage, SCRIPTED_PHRASES } from '../../language/index.ts'
import { createPg, type Pg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createCalls, type Calls } from '../index.ts'

// Live assist, S01: Anna calls, asks for a person in Polish, Marek answers;
// the agent listens and helps him; he ends the call with a summary on her case.
// Through casework and the scripted agent, against the local database (rolled back).

const root = createPg()
afterAll(() => root.end())

const MAREK = '17f8847be6bf83c9f64c669a'
const marek = admin(MAREK) as Extract<Actor, { kind: 'colleague' }>
const aylin = admin(AYLIN) as Extract<Actor, { kind: 'colleague' }>
const at = (time: string) => `2026-11-28T${time}:00+01:00`

let n = 0
const voice = (text: string, time: string): CaseEvent => ({
  id: `call-test-${Date.now()}-${++n}`,
  at: at(time),
  actor: { kind: 'guest', reservationId: ANNA },
  type: 'guest.said',
  reservationId: ANNA,
  text,
  channel: 'voice',
})

type World = { calls: Calls; pg: Pg; clock: ReturnType<typeof fixedClock> }
const scenario = (fn: (w: World) => Promise<void>) => () =>
  rolledBack(root, async (pg) => {
    const clock = fixedClock(at('10:20'))
    const casework = createCasework({ pg, model: scriptedModel })
    await fn({ calls: createCalls({ pg, casework, language: phrasebookLanguage(SCRIPTED_PHRASES), clock }), pg, clock })
  })

const one = async <T>(pg: Pg, sql: string, params: unknown[] = []) => (await query<T>(pg, sql, params))[0]
const lines = (pg: Pg, callId: string) =>
  query<{ speaker: string; said: string; english: string | null; for_guest: string | null }>(
    pg,
    `select speaker, said, english, for_guest from call_lines where call_id = $1 order by at, id`,
    [callId],
  )
const openCall = (pg: Pg) => one<{ id: string; case_id: string; status: string; guest_language: string }>(pg, `select id::text, case_id, status::text, guest_language from calls where reservation_resource_id = $1 and status <> 'ended'`, [ANNA])

/** Anna's heating case (10:20), then her call asking for a person (14:05). */
async function annaCalls({ calls, pg, clock }: World) {
  await calls.handle(voice('The heating is off again, the boiler shows F.28. Our two year old son is cold.', '10:20'))
  clock.set(at('14:05'))
  await calls.handle(voice(ANNA_CALL.asks.said, '14:05'))
  return openCall(pg)
}

describe('a call rings', () => {
  it(
    'when Anna asks for a person by voice, her call rings with her words in English',
    scenario(async (w) => {
      const call = await annaCalls(w)
      expect(call).toEqual({ id: expect.any(String), case_id: expect.stringMatching(/^C-/), status: 'ringing', guest_language: 'pl' })
      expect(await lines(w.pg, call.id)).toEqual([{ speaker: 'guest', said: ANNA_CALL.asks.said, english: ANNA_CALL.asks.english, for_guest: null }])
    }),
  )

  it(
    'a guest who writes in chat does not ring a call, nor does a voice turn that needs no person',
    scenario(async ({ calls, pg }) => {
      await calls.handle(voice('The heating is off again, the boiler shows F.28.', '10:20'))
      await calls.handle({ ...voice('Can I talk to a person please?', '10:30'), channel: 'chat' } as CaseEvent)
      expect(await openCall(pg)).toBeUndefined()
    }),
  )

  it(
    'asking again while it rings rings no second call',
    scenario(async (w) => {
      const call = await annaCalls(w)
      await w.calls.handle(voice('Hello? Can I talk to a person?', '14:06'))
      expect(await one(w.pg, `select count(*)::int as n from calls where reservation_resource_id = $1`, [ANNA])).toEqual({ n: 1 })
      expect((await lines(w.pg, call.id)).map((l) => l.speaker)).toEqual(['guest', 'guest'])
    }),
  )
})

describe('a colleague answers', () => {
  it(
    'Marek answers: the call is live and he holds Anna\'s conversation',
    scenario(async (w) => {
      const call = await annaCalls(w)
      const answered = await w.calls.answer(marek, call.id)
      expect(answered).toMatchObject({ ok: true, call: { status: 'live', colleague_id: MAREK } })
      expect(await one(w.pg, `select status::text, taken_over_by_id from cases where id = $1`, [call.case_id])).toEqual({ status: 'in_progress', taken_over_by_id: MAREK })
      // Answering again changes nothing; a second colleague is too late.
      expect(await w.calls.answer(marek, call.id)).toMatchObject({ ok: true })
      expect(await w.calls.answer(aylin, call.id)).toEqual({ ok: false, refusal: { code: 'conflict', reason: expect.any(String) } })
    }),
  )

  it(
    'Guest Experience cannot answer, and the call rings on for Guest Communication',
    scenario(async (w) => {
      const call = await annaCalls(w)
      const refused = await w.calls.answer(guestExperience() as Extract<Actor, { kind: 'colleague' }>, call.id)
      expect(refused).toEqual({ ok: false, refusal: { code: 'not_allowed', reason: expect.any(String) } })
      expect(await openCall(w.pg)).toMatchObject({ status: 'ringing' })
    }),
  )
})

describe('on the call', () => {
  it(
    'Anna\'s words are translated, and the copilot drafts what to say, tags the call, marks the step and proposes a job',
    scenario(async (w) => {
      const call = await annaCalls(w)
      await w.calls.answer(marek, call.id)
      await w.calls.handle(voice(ANNA_CALL.cold.said, '14:06'))

      expect((await lines(w.pg, call.id)).at(-1)).toEqual({ speaker: 'guest', said: ANNA_CALL.cold.said, english: ANNA_CALL.cold.english, for_guest: null })
      const assist = await w.calls.assist(call.id)
      expect(assist).toEqual({
        sayNext: { draftId: expect.any(String), text: expect.stringContaining('second heater') },
        playbook: { source: 'rule', title: 'No heating or hot water in the unit', steps: expect.any(Array), current: 6 },
        proposals: [
          {
            id: expect.any(String),
            title: 'Bring a second electric heater to Lindenhof Loft 31',
            team: 'property_management_de',
            urgency: 'high',
            scope: 'reservation',
            job: expect.objectContaining({ kind: 'bring_item', target: { scope: 'reservation', reservationId: ANNA } }),
            caseIds: [call.case_id],
            opened: false,
          },
        ],
        lookedUp: expect.arrayContaining([
          { label: 'Heating', value: 'Vaillant ecoTEC, installed 2009' },
          { label: 'On call', value: 'Sophie Wendt, Property Management' },
          expect.objectContaining({ label: 'Last repair' }),
          expect.objectContaining({ label: 'Compensation' }),
        ]),
        tags: ['Heating failure', 'Small child on site', 'Repeat issue', 'Frustrated'],
      })
      // The agent only suggested the job: nothing opened while Marek holds the conversation.
      expect(await one(w.pg, `select count(*)::int as n from jobs j join case_jobs cj on cj.job_id = j.id where cj.case_id = $1 and j.kind = 'bring_item'`, [call.case_id])).toEqual({ n: 0 })
    }),
  )

  it(
    'a cancelled technician job is no longer offered as coming: not in what was looked up, not in what to say',
    scenario(async (w) => {
      const call = await annaCalls(w)
      await w.calls.answer(marek, call.id)
      await query(
        w.pg,
        `update jobs set status = 'cancelled', waiting_for = null, cancelled_at = now(), cancel_reason = 'Not needed', dispatched_to_id = $1, booked_for = '2026-11-28T16:00:00+01:00'
         where id in (select job_id from case_jobs where case_id = $2)`,
        [KOWALCZYK, call.case_id],
      )
      await w.calls.handle(voice(ANNA_CALL.coming.said, '14:07'))
      const assist = (await w.calls.assist(call.id))!
      expect({
        technician: assist.lookedUp.filter((l) => l.label === 'Technician'),
        saysBooked: /booked for/.test(assist.sayNext?.text ?? ''),
      }).toEqual({ technician: [], saysBooked: false })
    }),
  )

  it(
    'what Marek says reaches Anna\'s conversation, and a draft he says is sent',
    scenario(async (w) => {
      const call = await annaCalls(w)
      await w.calls.answer(marek, call.id)
      await w.calls.handle(voice(ANNA_CALL.coming.said, '14:07'))
      const draft = (await w.calls.assist(call.id))!.sayNext!

      expect(await w.calls.say(marek, call.id, { id: 'turn-0001', text: draft.text, draftId: draft.draftId })).toMatchObject({ ok: true })
      w.clock.advance(5_000)
      expect(await w.calls.say(marek, call.id, { id: 'turn-0002', text: 'I stay on the line with you.' })).toMatchObject({ ok: true })
      // A retried turn is said once.
      await w.calls.say(marek, call.id, { id: 'turn-0002', text: 'I stay on the line with you.' })

      expect((await lines(w.pg, call.id)).filter((l) => l.speaker === 'colleague')).toEqual([
        { speaker: 'colleague', said: draft.text, english: draft.text, for_guest: draft.text },
        { speaker: 'colleague', said: 'I stay on the line with you.', english: 'I stay on the line with you.', for_guest: 'I stay on the line with you.' },
      ])
      expect(await query(w.pg, `select body, draft_status from messages where case_id = $1 and author_kind = 'colleague' order by created_at`, [call.case_id])).toEqual([
        { body: draft.text, draft_status: null },
        { body: 'I stay on the line with you.', draft_status: null },
      ])
      expect(await one(w.pg, `select draft_status::text from messages where id = $1`, [draft.draftId])).toEqual({ draft_status: 'sent' })
    }),
  )

})

describe('End call', () => {
  it(
    'puts the summary on Anna\'s case and hands the conversation back to the agent',
    scenario(async (w) => {
      const call = await annaCalls(w)
      await w.calls.answer(marek, call.id)
      await w.calls.handle(voice(ANNA_CALL.thanks.said, '14:09'))
      w.clock.set(at('14:09'))

      const ended = await w.calls.end(marek, call.id, { handBack: true })
      expect(ended).toMatchObject({ ok: true, call: { status: 'ended' } })
      expect(await one(w.pg, `select kind, summary from events where case_id = $1 and kind = 'call_ended'`, [call.case_id])).toEqual({
        kind: 'call_ended',
        summary: expect.stringMatching(/^Call with Anna, 4 min\. Marek talked with Anna for 4 min, in Polish\. Anna: "All right, thank you\."/),
      })
      expect(await one(w.pg, `select taken_over_by_id from cases where id = $1`, [call.case_id])).toEqual({ taken_over_by_id: null })
      expect(await w.calls.end(marek, call.id, { handBack: true })).toMatchObject({ ok: false, refusal: { code: 'conflict' } })
    }),
  )

  it(
    'keeps the conversation with the colleague when he does not hand back',
    scenario(async (w) => {
      const call = await annaCalls(w)
      await w.calls.answer(marek, call.id)
      expect(await w.calls.end(marek, call.id, { handBack: false })).toMatchObject({ ok: true })
      expect(await one(w.pg, `select taken_over_by_id from cases where id = $1`, [call.case_id])).toEqual({ taken_over_by_id: MAREK })
    }),
  )
})

describe('Call guest', () => {
  const chat = (text: string, time: string): CaseEvent => ({ ...voice(text, time), channel: 'chat' }) as CaseEvent
  /** Anna writes in the chat (Polish, the scripted phrase) and gets a case; nobody called yet. */
  async function annaWrites({ calls, pg }: World) {
    await calls.handle(chat(ANNA_CALL.cold.said, '10:20'))
    return (await one<{ id: string }>(pg, `select id from cases where reservation_resource_id = $1 order by created_at desc limit 1`, [ANNA])).id
  }

  it(
    'Marek calls Anna from her case: the call is live and his, he holds her conversation, and she is spoken to in Polish',
    scenario(async (w) => {
      const caseId = await annaWrites(w)
      const dialled = await w.calls.dial(marek, caseId)
      expect(dialled).toMatchObject({ ok: true, call: { case_id: caseId, status: 'live', colleague_id: MAREK, guest_language: 'pl' } })
      expect(await one(w.pg, `select taken_over_by_id from cases where id = $1`, [caseId])).toEqual({ taken_over_by_id: MAREK })
    }),
  )

  it(
    'pressing it again gives him the same call; a second colleague is refused while Marek is on it',
    scenario(async (w) => {
      const caseId = await annaWrites(w)
      const first = await w.calls.dial(marek, caseId)
      const again = await w.calls.dial(marek, caseId)
      expect(again).toEqual(first)
      expect(await w.calls.dial(aylin, caseId)).toEqual({ ok: false, refusal: { code: 'not_allowed', reason: expect.any(String) } })
      expect(await one(w.pg, `select count(*)::int as n from calls where case_id = $1`, [caseId])).toEqual({ n: 1 })
    }),
  )

  it(
    'a call that is ringing for the case is answered instead of starting a second one',
    scenario(async (w) => {
      const call = await annaCalls(w)
      expect(await w.calls.dial(marek, call.case_id)).toMatchObject({ ok: true, call: { id: call.id, status: 'live', colleague_id: MAREK } })
    }),
  )

  it(
    'Guest Experience cannot call the guest, and no call is left behind',
    scenario(async (w) => {
      const caseId = await annaWrites(w)
      const refused = await w.calls.dial(guestExperience() as Extract<Actor, { kind: 'colleague' }>, caseId)
      expect(refused).toEqual({ ok: false, refusal: { code: 'not_allowed', reason: expect.any(String) } })
      expect(await one(w.pg, `select count(*)::int as n from calls where case_id = $1`, [caseId])).toEqual({ n: 0 })
    }),
  )

  it(
    'a resolved case or one that does not exist cannot be called',
    scenario(async (w) => {
      const caseId = await annaWrites(w)
      await query(w.pg, `update cases set status = 'resolved', resolved_at = now() where id = $1`, [caseId])
      expect(await w.calls.dial(marek, caseId)).toEqual({ ok: false, refusal: { code: 'conflict', reason: expect.any(String) } })
      expect(await w.calls.dial(marek, 'C-999999')).toEqual({ ok: false, refusal: { code: 'not_found', reason: expect.any(String) } })
    }),
  )
})

describe('voice to voice', () => {
  const chat = (text: string, time: string): CaseEvent => ({ ...voice(text, time), channel: 'chat' }) as CaseEvent
  /** Anna writes in English in the chat and gets a case; nobody called yet. */
  async function annaWritesEnglish({ calls, pg }: World) {
    await calls.handle(chat('The heating is off again, the boiler shows F.28. Our two year old son is cold.', '10:20'))
    return (await one<{ id: string }>(pg, `select id from cases where reservation_resource_id = $1 order by created_at desc limit 1`, [ANNA])).id
  }

  it(
    'a guest who speaks English is called voice to voice, with a fresh secret room',
    scenario(async (w) => {
      const dialled = await w.calls.dial(marek, await annaWritesEnglish(w))
      expect(dialled).toMatchObject({ ok: true, call: { guest_language: 'en', voice_mode: 'direct', room: expect.stringMatching(/^[0-9a-f]{32}$/) } })
    }),
  )

  it(
    'a guest who speaks another language is relayed: translated, in the agent\'s voice',
    scenario(async (w) => {
      const call = await annaCalls(w)
      expect(await w.calls.answer(marek, call.id)).toMatchObject({ ok: true, call: { guest_language: 'pl', voice_mode: 'relayed', room: expect.stringMatching(/^[0-9a-f]{32}$/) } })
    }),
  )

  it(
    'the colleague on the call can switch it either way; nobody else can, nor on a call that is over',
    scenario(async (w) => {
      const call = await annaCalls(w)
      await w.calls.answer(marek, call.id)
      expect(await w.calls.setMode(marek, call.id, 'direct')).toMatchObject({ ok: true, call: { voice_mode: 'direct' } })
      expect(await w.calls.setMode(aylin, call.id, 'relayed')).toEqual({ ok: false, refusal: { code: 'not_allowed', reason: expect.any(String) } })
      await w.calls.end(marek, call.id, { handBack: false })
      expect(await w.calls.setMode(marek, call.id, 'relayed')).toEqual({ ok: false, refusal: { code: 'conflict', reason: expect.any(String) } })
    }),
  )

  it(
    'the guest gets her line only once the call is live, with her colleague\'s first name, and loses it when it ends',
    scenario(async (w) => {
      const call = await annaCalls(w)
      expect(await w.calls.lineFor(ANNA)).toBeNull()
      const answered = await w.calls.answer(marek, call.id)
      const room = answered.ok ? answered.call.room : null
      const marekFirst = (await one<{ name: string }>(w.pg, `select name from people where id = $1`, [MAREK])).name.split(/\s+/)[0]
      expect(await w.calls.lineFor(ANNA)).toEqual({ callId: call.id, room, mode: 'relayed', colleagueName: marekFirst })
      await w.calls.end(marek, call.id, { handBack: true })
      expect(await w.calls.lineFor(ANNA)).toBeNull()
    }),
  )

  it(
    'another guest never gets the room of Anna\'s call',
    scenario(async (w) => {
      const call = await annaCalls(w)
      await w.calls.answer(marek, call.id)
      // Sarah Whitfield, another guest staying at the same time.
      expect(await w.calls.lineFor('rsv-03585cf0370c')).toBeNull()
    }),
  )
})
