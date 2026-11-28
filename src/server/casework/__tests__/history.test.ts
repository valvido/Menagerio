import { afterAll, expect, it } from 'vitest'
import { scriptedModel, type AgentContext, type AgentModel } from '../../agent/index.ts'
import { createPg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createCasework } from '../index.ts'
import { ANNA, query, said } from './fixtures.ts'

// The agent knows what the guest already wrote on the booking channel before
// this app (data pack: conversations). S01: at 07:48 Anna wrote that their son
// is two years old; at 10:20 in the app she only asks "Any news?".

const root = createPg()
afterAll(() => root.end())

const ANY_NEWS = 'Any news? It is getting colder. The heater only warms the living room.'

it("a guest's earlier messages on the booking channel count: Anna's two year old makes the heating repair urgent", () =>
  rolledBack(root, async (pg) => {
    const outcome = await createCasework({ pg, model: scriptedModel }).handle(said(ANNA, ANY_NEWS, '2026-11-28T10:20:00+01:00'))
    const [job] = await query<{ urgency: string }>(pg, `select urgency from jobs where id = $1`, [outcome.changed.jobs[0]])
    expect(job).toEqual({ urgency: 'urgent' })
  }))

it('the agent sees the channel messages before the app, oldest first, written by the guest, a colleague or an automatic reply', () =>
  rolledBack(root, async (pg) => {
    let seen: AgentContext['messages'] = []
    const recording: AgentModel = { name: 'recording', decide: async (context) => ((seen = context.messages), []) }
    await createCasework({ pg, model: recording }).handle(said(ANNA, ANY_NEWS, '2026-11-28T10:20:00+01:00'))
    expect(seen.slice(-4).map((m) => [m.from, m.text.slice(0, 30)])).toEqual([
      ['system', 'Thank you for trying. I have p'],
      ['colleague', 'Hi Anna, this is Lena from Arb'],
      ['guest', 'Thank you. One heater for the '],
      ['guest', ANY_NEWS.slice(0, 30)],
    ])
  }))

// Door and key box codes reach a guest only through the door tools, which check
// who may open which door and when. The check-in message on the channel carries
// Anna's personal code (446749): the agent must not see it.
it("the agent never sees door codes from the channel's check-in message", () =>
  rolledBack(root, async (pg) => {
    let seen: AgentContext['messages'] = []
    const recording: AgentModel = { name: 'recording', decide: async (context) => ((seen = context.messages), []) }
    await createCasework({ pg, model: recording }).handle(said(ANNA, ANY_NEWS, '2026-11-28T10:20:00+01:00'))
    expect(seen.filter((m) => m.text.includes('446749'))).toEqual([])
  }))
