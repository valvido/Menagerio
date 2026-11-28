import { afterAll, describe, expect, it } from 'vitest'
import { scriptedModel, type AgentContext, type AgentModel, type DecideOptions, type ToolCall } from '../../agent/index.ts'
import { createPg, type Pg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createCasework, type Casework } from '../index.ts'
import { admin, ANNA, CAMILLE, event, guestExperience, query, said } from './fixtures.ts'

// Agent control (admin): Guest Communication pauses, stops, switches and
// approves, and casework enforces it when the agent decides and acts. Against
// the local database, rolled back.

const root = createPg()
afterAll(() => root.end())

const TAKEOVER_LINE = 'Thank you. A colleague from our guest team takes over now and will answer you here.'

const call = (name: string, args: Record<string, unknown> = {}): ToolCall => ({ name, args })
const proposing = (...calls: ToolCall[]): AgentModel => ({ name: 'fixed', decide: async () => calls })

/** Wraps a model and keeps what it was asked: the context, the tools offered and the level. */
function recording(inner: AgentModel) {
  const asked: { context: AgentContext; tools: string[]; level: DecideOptions['level'] }[] = []
  const model: AgentModel = {
    name: 'recording',
    decide: (context, tools, options) => {
      asked.push({ context, tools: tools.map((t) => t.name), level: options?.level })
      return inner.decide(context, tools, options)
    },
  }
  return { model, asked }
}

const scenario = (model: AgentModel, fn: (casework: Casework, pg: Pg) => Promise<void>) => () => rolledBack(root, (pg) => fn(createCasework({ pg, model }), pg))

const control = (body: Record<string, unknown>) => event(admin(), body)

const caseOf = async (pg: Pg, caseId: string) =>
  (
    await query<{ status: string; needs_you_reason: string | null; taken_over_by_id: string | null }>(
      pg,
      `select status, needs_you_reason, taken_over_by_id from cases where id = $1`,
      [caseId],
    )
  )[0]

const kindsOn = async (pg: Pg, caseId: string) =>
  (await query<{ kind: string }>(pg, `select kind from events where case_id = $1 and visibility = 'internal' order by id`, [caseId])).map((e) => e.kind)

const heldOn = (pg: Pg, caseId: string) =>
  query<{ id: string; tool: string; args: Record<string, unknown>; why: string; status: string }>(
    pg,
    `select id::text, tool, args, why, status::text from agent_held_actions where case_id = $1 order by created_at`,
    [caseId],
  )

const guestMessagesOn = async (pg: Pg, caseId: string) =>
  (await query<{ body: string }>(pg, `select body from messages where case_id = $1 and author_kind = 'agent' and visibility = 'guest' order by created_at`, [caseId])).map((m) => m.body)

/** Anna's heating case, opened by the scripted agent (with a job for Property Management). */
async function annasCase(casework: Casework) {
  const outcome = await casework.handle(said(ANNA, 'The heating is off and it is freezing.'))
  return { caseId: outcome.changed.cases[0], jobId: outcome.changed.jobs[0] }
}

describe('a paused or switched off agent', () => {
  it('paused on a case, it does not ask the model; the case goes to a person and the guest is told', () => {
    const rec = recording(scriptedModel)
    return scenario(rec.model, async (casework, pg) => {
      const { caseId } = await annasCase(casework)
      expect((await casework.handle(control({ type: 'agent.paused', caseId }))).refused).toBeUndefined()
      const asked = rec.asked.length

      const outcome = await casework.handle(said(ANNA, 'Hello? Still cold here.'))

      // The guest's own outcome carries no handovers (they are for colleagues): the case shows it.
      expect({ asked: rec.asked.length, replies: outcome.replies.map((r) => r.text), kase: await caseOf(pg, caseId) }).toEqual({
        asked,
        replies: [TAKEOVER_LINE],
        kase: { status: 'needs_you', needs_you_reason: 'agent_off', taken_over_by_id: null },
      })
      expect(await kindsOn(pg, caseId)).toContain('agent_held_back')
    })()
  })

  it('all agents paused, a guest with no case yet still gets one, handed to a person', () => {
    const rec = recording(scriptedModel)
    return scenario(rec.model, async (casework, pg) => {
      await casework.handle(control({ type: 'agent.switched', agent: 'all', on: false }))
      const outcome = await casework.handle(said(ANNA, 'The heating is off and it is freezing.'))
      const caseId = outcome.changed.cases[0]
      expect({ asked: rec.asked.length, replies: outcome.replies.map((r) => r.text) }).toEqual({ asked: 0, replies: [TAKEOVER_LINE] })
      expect(await caseOf(pg, caseId)).toEqual({ status: 'needs_you', needs_you_reason: 'agent_off', taken_over_by_id: null })
    })()
  })

  it('the voice agent off leaves the chat to the agent', () => {
    const rec = recording(scriptedModel)
    return scenario(rec.model, async (casework, pg) => {
      await casework.handle(control({ type: 'agent.switched', agent: 'voice', on: false }))
      const outcome = await casework.handle(said(ANNA, 'The heating is off and it is freezing.'))
      expect({ asked: rec.asked.length > 0, replied: outcome.replies.length > 0, handedToPerson: (await caseOf(pg, outcome.changed.cases[0])).needs_you_reason }).toEqual({
        asked: true,
        replied: true,
        handedToPerson: null,
      })
    })()
  })

  it('resumed, the agent answers again', () => {
    const rec = recording(scriptedModel)
    return scenario(rec.model, async (casework) => {
      const { caseId } = await annasCase(casework)
      await casework.handle(control({ type: 'agent.paused', caseId }))
      await casework.handle(control({ type: 'agent.resumed', caseId }))
      const asked = rec.asked.length
      await casework.handle(said(ANNA, 'Any news?'))
      expect(rec.asked.length).toBe(asked + 1)
      expect((await casework.handle(control({ type: 'agent.resumed', caseId }))).refused).toEqual({ code: 'conflict', reason: 'the agent is not paused on this case' })
    })()
  })
})

describe('tools', () => {
  it('a tool switched off is not offered to the model', () => {
    const rec = recording(scriptedModel)
    return scenario(rec.model, async (casework) => {
      await casework.handle(control({ type: 'tool.set', tool: 'openJob', mode: 'off', maxPerStay: null }))
      await casework.handle(said(ANNA, 'The heating is off and it is freezing.'))
      expect(rec.asked[0].tools).not.toContain('openJob')
      expect(rec.asked[0].tools).toContain('reply')
    })()
  })

  it(
    'a tool over its limit per stay is refused on the timeline',
    scenario(
      proposing(
        call('openCase', { title: 'Noise', guestTitle: 'Noise', urgency: 'low' }),
        call('openJob', { kind: 'check', title: 'Check the noise', scope: 'unit', team: 'property_management', urgency: 'low' }),
        call('reply', { text: 'We are on it.' }),
      ),
      async (casework, pg) => {
        await casework.handle(control({ type: 'tool.set', tool: 'openJob', mode: 'on', maxPerStay: 1 }))
        const first = await casework.handle(said(ANNA, 'The neighbours are loud.'))
        const caseId = first.changed.cases[0]
        const second = await casework.handle(said(ANNA, 'Still loud.'))
        expect({ firstJobs: first.changed.jobs.length, secondJobs: second.changed.jobs.length, secondReply: second.replies.map((r) => r.text) }).toEqual({
          firstJobs: 1,
          secondJobs: 0,
          secondReply: ['We are on it.'],
        })
        const [refused] = await query<{ summary: string }>(pg, `select summary from events where case_id = $1 and kind = 'agent_tool_refused'`, [caseId])
        expect(refused.summary).toBe('Refused openJob: openJob reached its limit of 1 per stay')
      },
    ),
  )

  it(
    'a guest is never left without an answer: reply and handing to a person cannot be switched off or limited',
    scenario(scriptedModel, async (casework) => {
      const set = (tool: string, mode: string, maxPerStay: number | null) => casework.handle(control({ type: 'tool.set', tool, mode, maxPerStay }))
      const refused = (tool: string) => ({ code: 'conflict', reason: `${tool} always stays on: a guest is never left without an answer` })
      expect({
        replyOff: (await set('reply', 'off', null)).refused,
        replyLimited: (await set('reply', 'on', 3)).refused,
        replyAsks: (await set('reply', 'ask', null)).refused,
        handOff: (await set('handToPerson', 'off', null)).refused,
        handAsks: (await set('handToPerson', 'ask', null)).refused,
      }).toEqual({ replyOff: refused('reply'), replyLimited: refused('reply'), replyAsks: undefined, handOff: refused('handToPerson'), handAsks: { code: 'conflict', reason: 'handToPerson cannot wait for a person' } })
    }),
  )

  it(
    'what the agent tells the guest stays off the case timeline, which Property Management reads',
    scenario(scriptedModel, async (casework, pg) => {
      const { caseId } = await annasCase(casework)
      const sent = await guestMessagesOn(pg, caseId)
      await casework.handle(control({ type: 'tool.set', tool: 'reply', mode: 'ask', maxPerStay: null }))
      await casework.handle(said(ANNA, 'Any news on the heating?'))
      const [held] = await heldOn(pg, caseId)
      const timeline = await query<{ summary: string; data: string }>(pg, `select summary, data::text as data from events where case_id = $1 and kind in ('agent_called', 'agent_held')`, [caseId])
      const words = [...sent, String(held.args.text)].filter((w) => w.length > 20)
      expect({ calls: timeline.length > 0, held: held.tool, leaked: timeline.filter((e) => words.some((w) => e.summary.includes(w.slice(0, 40)) || e.data.includes(w.slice(0, 40)))) }).toEqual({
        calls: true,
        held: 'reply',
        leaked: [],
      })
    }),
  )

  it(
    'only a tool that waits for nothing outside can ask first',
    scenario(scriptedModel, async (casework) => {
      expect((await casework.handle(control({ type: 'tool.set', tool: 'followWorkflow', mode: 'ask', maxPerStay: null }))).refused).toEqual({
        code: 'conflict',
        reason: 'followWorkflow cannot wait for a person',
      })
      expect((await casework.handle(control({ type: 'tool.set', tool: 'teleport', mode: 'off', maxPerStay: null }))).refused).toEqual({ code: 'not_found', reason: 'no tool teleport' })
    }),
  )

  it(
    'only Guest Communication controls the agent',
    scenario(scriptedModel, async (casework) => {
      const outcome = await casework.handle(event(guestExperience(), { type: 'agent.switched', agent: 'all', on: false }))
      expect(outcome.refused).toEqual({ code: 'not_allowed', reason: 'only Guest Communication talks to the guest' })
    }),
  )
})

describe('held for approval', () => {
  const asksFirst = (casework: Casework) => casework.handle(control({ type: 'tool.set', tool: 'reply', mode: 'ask', maxPerStay: null }))
  const noisy = proposing(call('openCase', { title: 'Noise', guestTitle: 'Noise', urgency: 'low' }), call('reply', { text: 'We are on it.' }))

  it(
    'a tool that asks first is held instead of run, and Approve runs it as the agent would have',
    scenario(noisy, async (casework, pg) => {
      await asksFirst(casework)
      const outcome = await casework.handle(said(ANNA, 'The neighbours are loud.'))
      const caseId = outcome.changed.cases[0]
      const [held] = await heldOn(pg, caseId)
      expect({ replies: outcome.replies, held: { ...held, id: undefined } }).toEqual({
        replies: [],
        held: { id: undefined, tool: 'reply', args: { text: 'We are on it.' }, why: 'reply asks a person first', status: 'held' },
      })

      const approved = await casework.handle(control({ type: 'action.approved', actionId: held.id }))
      expect({ replies: approved.replies.map((r) => r.text), status: (await heldOn(pg, caseId))[0].status, sent: await guestMessagesOn(pg, caseId) }).toEqual({
        replies: ['We are on it.'],
        status: 'approved',
        sent: ['We are on it.'],
      })
      expect((await casework.handle(control({ type: 'action.approved', actionId: held.id }))).refused).toEqual({ code: 'conflict', reason: 'the action was already approved' })
    }),
  )

  it(
    'Approve with changed words sends the changed words; arguments that do not fit are refused',
    scenario(noisy, async (casework, pg) => {
      await asksFirst(casework)
      const caseId = (await casework.handle(said(ANNA, 'The neighbours are loud.'))).changed.cases[0]
      const [held] = await heldOn(pg, caseId)
      expect((await casework.handle(control({ type: 'action.approved', actionId: held.id, args: { words: 'x' } }))).refused?.code).toBe('conflict')
      await casework.handle(control({ type: 'action.approved', actionId: held.id, args: { text: 'Sorry, Anna. I am asking the building to keep it down.' } }))
      expect(await guestMessagesOn(pg, caseId)).toEqual(['Sorry, Anna. I am asking the building to keep it down.'])
    }),
  )

  it('telling the agent what to do instead dismisses the held call, and the instruction reaches its next decision', () => {
    const rec = recording(noisy)
    return scenario(rec.model, async (casework, pg) => {
      await asksFirst(casework)
      const caseId = (await casework.handle(said(ANNA, 'The neighbours are loud.'))).changed.cases[0]
      const [held] = await heldOn(pg, caseId)
      await casework.handle(control({ type: 'agent.told', caseId, text: 'Offer earplugs from the welcome box.', insteadOf: held.id }))

      const last = rec.asked.at(-1)!
      expect({
        held: (await heldOn(pg, caseId)).map((h) => h.status),
        trigger: last.context.trigger,
        instructions: last.context.instructions?.map((i) => i.text),
      }).toEqual({
        // The agent's answer to the instruction is held again: reply still asks first.
        held: ['dismissed', 'held'],
        trigger: { kind: 'colleague_instruction', text: 'Offer earplugs from the welcome box.' },
        instructions: ['Offer earplugs from the welcome box.'],
      })
    })()
  })

  it('Careful on a case holds every message and decides at the careful level', () => {
    const rec = recording(noisy)
    return scenario(rec.model, async (casework, pg) => {
      const caseId = (await casework.handle(said(ANNA, 'The neighbours are loud.'))).changed.cases[0]
      await casework.handle(control({ type: 'agent.levelSet', caseId, level: 'careful' }))
      const outcome = await casework.handle(said(ANNA, 'Still loud.'))
      expect({ replies: outcome.replies, held: (await heldOn(pg, caseId)).map((h) => [h.tool, h.status]), level: rec.asked.at(-1)!.level }).toEqual({
        replies: [],
        held: [['reply', 'held']],
        level: 'careful',
      })
    })()
  })
})

describe('Undo', () => {
  it(
    'cancels the job the agent opened; then there is nothing left to undo',
    scenario(scriptedModel, async (casework, pg) => {
      const { caseId, jobId } = await annasCase(casework)
      const undone = await casework.handle(control({ type: 'action.undone', caseId }))
      const [job] = await query<{ status: string }>(pg, `select status from jobs where id = $1`, [jobId])
      expect({ refused: undone.refused, job: job.status }).toEqual({ refused: undefined, job: 'cancelled' })
      expect((await casework.handle(control({ type: 'action.undone', caseId }))).refused).toEqual({
        code: 'conflict',
        reason: 'nothing the agent did on this case can be undone',
      })
    }),
  )

  it(
    'a sent message cannot be undone',
    scenario(proposing(call('openCase', { title: 'Noise', guestTitle: 'Noise', urgency: 'low' }), call('reply', { text: 'We are on it.' })), async (casework) => {
      const caseId = (await casework.handle(said(ANNA, 'The neighbours are loud.'))).changed.cases[0]
      expect((await casework.handle(control({ type: 'action.undone', caseId }))).refused?.code).toBe('conflict')
    }),
  )
})

describe('Stop all', () => {
  it('hands every case the agent holds to people and tells each guest; a case a colleague took stays with them', () => {
    const rec = recording(scriptedModel)
    return scenario(rec.model, async (casework, pg) => {
      const { caseId: anna } = await annasCase(casework)
      const camille = (await casework.handle(said(CAMILLE, 'The heating is off here too.'))).changed.cases[0]
      await casework.handle(control({ type: 'staff.tookOver', caseId: camille }))

      const outcome = await casework.handle(control({ type: 'agent.stoppedAll' }))

      expect({
        handed: outcome.handedToPerson.filter((h) => h.caseId === anna || h.caseId === camille),
        anna: await caseOf(pg, anna),
        told: (await guestMessagesOn(pg, anna)).at(-1),
        camille: (await caseOf(pg, camille)).taken_over_by_id !== null,
        switch: (await query<{ is_on: boolean }>(pg, `select is_on from agent_switches where agent = 'all'`))[0].is_on,
      }).toEqual({
        handed: [{ caseId: anna, reason: 'agent_off' }],
        anna: { status: 'needs_you', needs_you_reason: 'agent_off', taken_over_by_id: null },
        told: TAKEOVER_LINE,
        camille: true,
        switch: false,
      })

      // Nothing more from the agent until it is switched on again.
      const asked = rec.asked.length
      await casework.handle(said(ANNA, 'Hello?'))
      expect(rec.asked.length).toBe(asked)
    })()
  })
})
