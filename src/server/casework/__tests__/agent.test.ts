import { afterAll, describe, expect, it } from 'vitest'
import { scriptedModel, type AgentModel, type ToolCall } from '../../agent/index.ts'
import { createPg, type Pg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createCasework, tool, type Casework } from '../index.ts'
import { admin, ANNA, DANIEL, event, needsYouReasonOf, openDrafts, PM_BERLIN, query, said } from './fixtures.ts'
import { z } from 'zod'

// What casework does with the tool calls the agent proposes: the model
// proposes, casework checks and decides. Against the local database, rolled back.

const root = createPg()
afterAll(() => root.end())

/** A model that always proposes the same calls. */
const proposing = (...calls: ToolCall[]): AgentModel => ({ name: 'fixed', decide: async () => calls })
const call = (name: string, args: Record<string, unknown> = {}): ToolCall => ({ name, args })

const scenario = (model: AgentModel, fn: (casework: Casework, pg: Pg) => Promise<void>, extra?: Parameters<typeof createCasework>[0]['tools']) => () =>
  rolledBack(root, (pg) => fn(createCasework({ pg, model, tools: extra }), pg))

const timeline = (pg: Pg, caseId: string) =>
  query<{ kind: string; summary: string }>(pg, `select kind, summary from events where case_id = $1 and visibility = 'internal' order by id`, [caseId])

describe('the agent proposes, casework checks', () => {
  it(
    'an unknown tool and invalid arguments are refused on the timeline, and the other calls still run',
    scenario(
      proposing(
        call('openCase', { title: 'Noise', guestTitle: 'Noise', urgency: 'medium' }),
        call('unlockEverything'),
        call('openJob', { kind: 'repair', title: 'x', scope: 'galaxy', team: 'property_management', urgency: 'high' }),
        call('reply', { text: 'We are on it.' }),
      ),
      async (casework, pg) => {
        const outcome = await casework.handle(said(ANNA, 'The neighbours are loud.'))
        const caseId = outcome.changed.cases[0]
        expect({ replies: outcome.replies.map((r) => r.text), jobs: outcome.changed.jobs }).toEqual({ replies: ['We are on it.'], jobs: [] })
        expect((await timeline(pg, caseId)).map((e) => e.kind)).toEqual(['case_opened', 'agent_tool_refused', 'agent_tool_refused'])
      },
    ),
  )

  it(
    'while a colleague holds the conversation, opening a job or handing to a person is only suggested',
    scenario(
      proposing(
        call('openJob', { kind: 'repair', title: 'Fix the window', scope: 'unit', team: 'property_management', urgency: 'medium' }),
        call('handToPerson', { reason: 'agent_unsure', note: 'Unsure' }),
        call('reply', { text: 'Suggested answer' }),
      ),
      async (casework, pg) => {
        const opened = await createCasework({ pg, model: scriptedModel }).handle(said(ANNA, 'The heating is off.'))
        const heatingCase = opened.changed.cases[0]
        await casework.handle(event(admin(), { type: 'staff.tookOver', caseId: heatingCase }))
        const outcome = await casework.handle(said(ANNA, 'And the window is broken.'))
        expect({ jobs: outcome.changed.jobs, replies: outcome.replies }).toEqual({ jobs: [], replies: [] })
        expect(await needsYouReasonOf(pg, heatingCase)).toBeNull()
        expect((await openDrafts(pg, heatingCase)).map((d) => d.body)).toEqual(['Suggested answer'])
        expect((await timeline(pg, heatingCase)).filter((e) => e.kind === 'agent_suggested')).toHaveLength(2)
      },
    ),
  )

  it(
    'the agent can only dispatch to an outside company it was offered',
    scenario(
      proposing(call('openJob', { kind: 'repair', title: 'Fix it', scope: 'unit', team: 'property_management', urgency: 'low', dispatchedToId: 'ffffffffffffffffffffffff' })),
      async (casework, pg) => {
        const outcome = await casework.handle(said(ANNA, 'Something is broken.'))
        expect(await query(pg, `select dispatched_to_id, handed_to_id from jobs where id = $1`, [outcome.changed.jobs[0]])).toEqual([
          { dispatched_to_id: null, handed_to_id: PM_BERLIN },
        ])
      },
    ),
  )

  it(
    'when no rule fits, the agent proposes a learned rule that waits for approval',
    scenario(scriptedModel, async (casework, pg) => {
      const outcome = await casework.handle(said(ANNA, 'Can I bring my dog tomorrow?'))
      expect(await needsYouReasonOf(pg, outcome.changed.cases[0])).toBe('agent_unsure')
      expect(await query(pg, `select status, source, times_used from rules where title = 'Guest asks about a dog'`)).toEqual([
        { status: 'waiting_for_approval', source: 'learned', times_used: 0 },
      ])
    }),
  )

  it(
    'following the same rule twice on a case counts it once',
    scenario(scriptedModel, async (casework, pg) => {
      const count = async () => (await query<{ n: number }>(pg, `select times_used as n from rules where title = 'No heating or hot water in the unit'`))[0].n
      const before = await count()
      await casework.handle(said(ANNA, 'The heating is off.'))
      await casework.handle(said(ANNA, 'Still no heating, it is freezing.'))
      expect(await count()).toBe(before + 1)
    }),
  )

  it(
    'another package can give the agent a tool of its own',
    scenario(
      proposing(call('openCase', { title: 'Locked out', guestTitle: 'Getting in', urgency: 'urgent' }), call('ping', { door: 'apartment' })),
      async (casework, pg) => {
        const outcome = await casework.handle(said(ANNA, 'I cannot get in.'))
        expect((await timeline(pg, outcome.changed.cases[0])).map((e) => e.summary)).toContain('ping apartment')
      },
      [
        tool({
          name: 'ping',
          description: 'test tool',
          parameters: z.object({ door: z.string() }),
          whileColleagueHolds: 'suggest',
          async run(ctx, { door }) {
            await ctx.tx`insert into events (case_id, kind, summary, actor_kind) values (${ctx.session.kase!.id}, 'pinged', ${'ping ' + door}, 'agent')`
          },
        }),
      ],
    ),
  )
})

describe('S02: the lock battery event', () => {
  const battery = (id?: string) => ({ ...event({ kind: 'system', source: 'lock' }, { type: 'device.reported', lockId: 'sml-a8eb8ee4c426', report: 'battery_critical' }, '2026-11-28T18:30:00+01:00'), ...(id ? { id } : {}) })

  it(
    'a dying lock on tonight\'s arrival becomes an urgent job for Property Management Berlin, without telling the guest',
    scenario(scriptedModel, async (casework, pg) => {
      const outcome = await casework.handle(battery())
      expect({ replies: outcome.replies, cases: outcome.changed.cases, jobs: outcome.changed.jobs.length }).toEqual({ replies: [], cases: [], jobs: 1 })
      expect(await query(pg, `select kind, scope, unit_resource_id, handed_to_id, urgency, status from jobs where id = $1`, [outcome.changed.jobs[0]])).toEqual([
        { kind: 'repair', scope: 'unit', unit_resource_id: 'unt-04d1cfc2733a', handed_to_id: PM_BERLIN, urgency: 'urgent', status: 'to_do' },
      ])
      expect(await query(pg, `select 1 from messages where reservation_resource_id = $1`, [DANIEL])).toEqual([])
    }),
  )

  it(
    'the lock reporting again does not open a second job',
    scenario(scriptedModel, async (casework, pg) => {
      await casework.handle(battery())
      await casework.handle(battery())
      expect(await query(pg, `select count(*)::int as n from jobs where unit_resource_id = 'unt-04d1cfc2733a' and status <> 'done'`)).toEqual([{ n: 1 }])
    }),
  )
})
