import { afterAll, describe, expect, it } from 'vitest'
import type { Actor, CaseEvent } from '../../../domain/events/index.ts'
import { scriptedModel } from '../../agent/index.ts'
import { createCalls, type Calls } from '../../calls/index.ts'
import { admin, DANIEL, event, LENA, query, SOPHIE } from '../../casework/__tests__/fixtures.ts'
import { createCasework } from '../../casework/index.ts'
import { fixedClock } from '../../clock/index.ts'
import { doorTools } from '../../doors/index.ts'
import { phrasebookLanguage } from '../../language/index.ts'
import { databaseLockStore, simulatedLocks, type DeviceReport } from '../../locks/index.ts'
import { createPg, type Pg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { SCRIPTED_PHRASES } from '../../world/index.ts'
import { createNight, type Night } from '../index.ts'

// S02 at night: the lock dies, Daniel calls at 23:52 and asks for a person,
// the call goes to Marek on the night phone; Marek sends the key box code from
// the "do this now" steps; at 06:50 the handover lists Daniel's case as open
// with the battery job for Sophie, and Lena owns it from the day shift.
// Through casework, the scripted agent, the door tools and Live assist's
// calls, against the local database (rolled back).

const root = createPg()
afterAll(() => root.end())

const MAREK = '17f8847be6bf83c9f64c669a'
const marek = admin(MAREK) as Extract<Actor, { kind: 'colleague' }>
const lena = admin(LENA) as Extract<Actor, { kind: 'colleague' }>
const APARTMENT_LOCK = 'sml-a8eb8ee4c426'
const GATE_LOCK = 'sml-66f47d830895'
const HOUSE_DOOR_LOCK = 'sml-32265bcdf9fd'
const at = (time: string, day = '28') => `2026-11-${day}T${time}:00+01:00`

type World = { night: Night; calls: Calls; pg: Pg; play(lockId: string, report: DeviceReport, time: string): Promise<void>; clock: ReturnType<typeof fixedClock> }
const s02 = (fn: (w: World) => Promise<void>) => () =>
  rolledBack(root, async (pg) => {
    const clock = fixedClock(at('18:30'))
    const locks = simulatedLocks({ store: databaseLockStore(pg), clock })
    const casework = createCasework({ pg, model: scriptedModel, tools: doorTools({ locks }) })
    const calls = createCalls({ pg, casework, language: phrasebookLanguage(SCRIPTED_PHRASES), clock })
    const night = createNight({ pg, casework: calls, clock })
    const play = async (lockId: string, report: DeviceReport, time: string) => {
      clock.set(at(time))
      await locks.play(lockId, report)
      await night.handle(event({ kind: 'system', source: 'lock' }, { type: 'device.reported', lockId, report }, at(time)))
    }
    await fn({ night, calls, pg, play, clock })
  })

const voice = (text: string, time: string): CaseEvent => ({
  id: `night-test-${Date.now()}-${time}`,
  at: at(time),
  actor: { kind: 'guest', reservationId: DANIEL },
  type: 'guest.said',
  reservationId: DANIEL,
  text,
  channel: 'voice',
})

/** The evening as S02 plays it, then Daniel calls the guest line at 23:52 and asks for a person. */
async function danielCalls(w: World) {
  await w.play(APARTMENT_LOCK, 'battery_critical', '18:30')
  await w.play(GATE_LOCK, 'code_used', '23:41')
  await w.play(HOUSE_DOOR_LOCK, 'code_used', '23:44')
  await w.play(APARTMENT_LOCK, 'unreachable', '23:46')
  w.clock.set(at('23:52'))
  await w.night.handle(voice('The apartment door does not open. Can I talk to a person please?', '23:52'))
  const [call] = await query<{ id: string; case_id: string; routed_to_id: string | null }>(
    w.pg,
    `select id::text, case_id, routed_to_id from calls where reservation_resource_id = $1 and status <> 'ended'`,
    [DANIEL],
  )
  return call
}

describe('a call at night', () => {
  it(
    'rings for the night phone, who gets an SMS',
    s02(async (w) => {
      const call = await danielCalls(w)
      const sms = await query<{ to_address: string; body: string }>(w.pg, `select to_address, body from notifications where to_person_id = $1`, [MAREK])
      expect({ routedTo: call.routed_to_id, sms }).toEqual({
        routedTo: MAREK,
        sms: [{ to_address: '+493023125192', body: 'Erio: Daniel Okafor (Lindenhof Studio 11) is calling the guest line. Answer on the night phone.' }],
      })
    }),
  )

  it(
    'the call screen shows what the locks did, what the agent warns about, and the key box first',
    s02(async (w) => {
      const call = await danielCalls(w)
      const brief = await w.night.brief(call.id)
      expect({
        caller: brief?.caller,
        happened: brief?.happened.map((h) => [h.text, h.ok]),
        warnings: brief?.warnings.map((x) => x.kind),
        steps: brief?.steps.map((s) => s.kind),
        call: brief?.steps.find((s) => s.kind === 'call'),
      }).toEqual({
        caller: { name: 'Daniel Okafor', unitName: 'Lindenhof Studio 11', language: 'en' },
        happened: [
          ['Courtyard gate opened · 23:41', true],
          ['House door opened · 23:44', true],
          ['Apartment lock not reachable · 23:46', false],
        ],
        warnings: ['battery_not_changed'],
        steps: ['send_key_box', 'call'],
        call: expect.objectContaining({ personId: SOPHIE, name: 'Sophie Wendt', called: false }),
      })
    }),
  )
})

describe('Marek sends the key box code', () => {
  it(
    'in the chat and by SMS, with the job to bring the key back; the step is done',
    s02(async (w) => {
      const call = await danielCalls(w)
      const answered = await answer(w, call.id)
      expect(answered).toBe(true)
      const result = await w.night.sendKeyBox(marek, call.case_id)
      const [chat] = await query<{ body: string }>(w.pg, `select body from messages where case_id = $1 and author_kind = 'colleague' order by created_at desc limit 1`, [call.case_id])
      const sms = await query<{ to_address: string; body: string }>(w.pg, `select to_address, body from notifications where case_id = $1 and to_person_id is null`, [call.case_id])
      const jobs = await query<{ title: string; status: string }>(w.pg, `select j.title, j.status from case_jobs cj join jobs j on j.id = cj.job_id where cj.case_id = $1 order by j.created_at`, [call.case_id])
      const brief = await w.night.brief(call.id)
      expect({
        result,
        codeInChat: chat.body.includes('2580'),
        sms: sms.map((s) => [s.to_address, s.body.includes('2580')]),
        jobs: jobs.map((j) => j.title),
        keyStep: brief?.steps[0],
      }).toEqual({
        result: { ok: true, sms: true },
        codeInChat: true,
        sms: [['+2340007893990', true]],
        jobs: ['Change lock batteries (5%) · Lindenhof Studio 11', 'Backup key must go back · Lindenhof Studio 11'],
        keyStep: expect.objectContaining({ kind: 'send_key_box', done: true }),
      })
    }),
  )

  it(
    'twice is once: one message, one SMS, one job',
    s02(async (w) => {
      const call = await danielCalls(w)
      await answer(w, call.id)
      await w.night.sendKeyBox(marek, call.case_id)
      await w.night.sendKeyBox(marek, call.case_id)
      const [counts] = await query<{ messages: number; sms: number; jobs: number }>(
        w.pg,
        `select (select count(*)::int from messages where case_id = $1 and author_kind = 'colleague') as messages,
                (select count(*)::int from notifications where case_id = $1 and to_person_id is null) as sms,
                (select count(*)::int from case_jobs cj join jobs j on j.id = cj.job_id where cj.case_id = $1 and j.title like 'Backup key%') as jobs`,
        [call.case_id],
      )
      expect(counts).toEqual({ messages: 1, sms: 1, jobs: 1 })
    }),
  )

  it(
    'Property Management may not send it: only Guest Communication talks to the guest',
    s02(async (w) => {
      const call = await danielCalls(w)
      const sophie = { kind: 'colleague', personId: SOPHIE, teamId: '9b16942684b928b98f33f5f4', role: 'admin' } as const
      expect(await w.night.sendKeyBox(sophie, call.case_id)).toMatchObject({ ok: false, refusal: { code: 'not_allowed' } })
    }),
  )

  it(
    'not after check-out: the code goes only to a guest during their stay',
    s02(async (w) => {
      const call = await danielCalls(w)
      w.clock.set('2026-12-01T12:00:00+01:00') // Daniel checks out on 1 December at 11:00
      expect(await w.night.sendKeyBox(marek, call.case_id)).toMatchObject({ ok: false, refusal: { code: 'not_allowed' } })
    }),
  )
})

describe('the morning handover', () => {
  it(
    'lists Daniel\'s case as open with the battery job for Sophie, Marek hands it to Lena, Lena owns it',
    s02(async (w) => {
      const call = await danielCalls(w)
      await answer(w, call.id)
      await w.night.sendKeyBox(marek, call.case_id)
      await w.night.called(marek, call.case_id, SOPHIE)
      w.clock.set(at('06:50', '29'))

      const draft = await w.night.handover()
      const daniel = draft.lines.find((l) => l.caseId === call.case_id)!
      expect({ id: draft.id, from: draft.from?.name, to: draft.to?.name, mark: daniel.mark, sophie: daniel.line.includes('Change lock batteries (5%) · Lindenhof Studio 11 (Sophie Wendt)'), callsTaken: draft.log.callsTaken }).toEqual({
        id: null,
        from: 'Marek Nowak',
        to: 'Lena Hartmann',
        mark: 'open',
        sophie: true,
        callsTaken: 1,
      })

      const handed = await w.night.handOver(marek, { toId: LENA, lines: draft.lines.map((l) => ({ caseId: l.caseId, mark: l.mark, line: l.caseId === call.case_id ? `${l.line} Edited by Marek.` : l.line })) })
      expect(handed.ok).toBe(true)
      expect(await w.night.handOver(marek, { toId: LENA, lines: [] })).toMatchObject({ ok: false, refusal: { code: 'conflict' } })

      const id = (handed as { id: string }).id
      expect(await w.night.confirm(lena, id, call.case_id)).toEqual({ ok: true })
      const after = await w.night.handover()
      const line = after.lines.find((l) => l.caseId === call.case_id)!
      expect({ id: after.id, to: after.to?.name, edited: line.line.endsWith('Edited by Marek.'), owner: line.confirmedBy?.name }).toEqual({
        id,
        to: 'Lena Hartmann',
        edited: true,
        owner: 'Lena Hartmann',
      })
    }),
  )
})

/** Marek answers the call in Live assist: he holds Daniel's conversation from now on. */
async function answer(w: World, callId: string) {
  return (await w.calls.answer(marek, callId)).ok
}
