import { afterAll, expect, it } from 'vitest'
import type { AgentContext, AgentModel } from '../../agent/index.ts'
import { createPg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createCasework } from '../index.ts'
import { ANNA, CAMILLE, said } from './fixtures.ts'

// What the agent knows comes from the Playbook's brain: the brief for the
// guest's unit, on the topic they write about. These are the situations of the
// data pack where the facts decide the answer (plan package 24).

const HENRIK = 'rsv-c3c3c18f9dec' // Kanalblick Work and Stay, S09
const CARLOS = 'rsv-7d4f21c4d58c' // Kanalblick Loft, S05
const SARAH = 'rsv-03585cf0370c' // Lindenhof Balcony 21, front building, S04

const root = createPg()
afterAll(() => root.end())

/** What the agent is given to know when this guest writes this. */
async function knowledgeFor(reservationId: string, text: string): Promise<NonNullable<AgentContext['knowledge']>> {
  let seen: AgentContext['knowledge']
  const recording: AgentModel = { name: 'recording', decide: async (context) => ((seen = context.knowledge), []) }
  await rolledBack(root, async (pg) => {
    await createCasework({ pg, model: recording }).handle(said(reservationId, text, '2026-11-28T10:20:00+01:00'))
  })
  if (!seen) throw new Error('the agent was given no knowledge')
  return seen
}

const titles = (entries: { title: string }[]) => entries.map((e) => e.title)

it('S09: the agent is told the router note is out of date, and is given the repair that replaced the router', async () => {
  const knowledge = await knowledgeFor(HENRIK, 'The internet is down since 08:30 and I have a client call at 11:00.')
  expect({
    topic: knowledge.topic,
    checkFirst: knowledge.checkFirst.map((c) => c.what),
    hasCheckNodeIds: knowledge.checkFirst.every((c) => c.nodeIds.length > 0),
    repair: knowledge.facts.find((f) => f.title.startsWith('Replace the router'))?.text.includes('FRITZ!Box'),
    oldNote: knowledge.facts.find((f) => f.title === 'Kanalblick 1.2 internet')?.needsChecking,
  }).toEqual({
    topic: 'Internet',
    checkFirst: ['Two wifi network names for Kanalblick Work and Stay', '"Kanalblick 1.2 internet" may be out of date'],
    hasCheckNodeIds: true,
    repair: true,
    oldNote: true,
  })
})

it('S03: the agent knows the mould in Garden Flat 02 keeps coming back', async () => {
  const knowledge = await knowledgeFor(CAMILLE, 'There is black mould on the bathroom ceiling and my daughter has asthma.')
  expect(knowledge.checkFirst.map((c) => c.what)).toEqual(['Mould and damp keeps coming back in Lindenhof Garden Flat 02'])
})

it('S05: the agent knows the washing machine is out of order, whatever the unit data promises', async () => {
  const knowledge = await knowledgeFor(CARLOS, 'Does the flat have a washing machine? We need to wash football kits.')
  expect(knowledge.checkFirst.map((c) => c.what)).toEqual(['Washing machine in Kanalblick Loft is out of order'])
})

it('S04: the agent is given the email about the heating work in the front building today', async () => {
  const knowledge = await knowledgeFor(SARAH, 'The shower is ice cold and the radiators are cold too.')
  expect(knowledge.announcements.map((a) => [a.title, a.takesEffect, a.about])).toEqual([['WG: Wartungsarbeiten Heizung Vorderhaus', '2026-11-28', 'Lindenhof front building']])
})

// Marek holds Guest Communication's night phone, Sophie is on call for Property Management Berlin this weekend.
it('S01: the agent is given the boiler repair history and who acts, and no code or password', async () => {
  const knowledge = await knowledgeFor(ANNA, 'The boiler shows F.28 again, no heating.')
  expect({
    history: titles(knowledge.facts).includes('No heating, gas boiler shows F.28'),
    quote: titles(knowledge.announcements),
    onCall: knowledge.whoActs.filter((w) => w.role === 'on call').map((w) => w.name),
    technician: knowledge.whoActs.filter((w) => w.role === 'outside company').map((w) => w.name),
    secrets: ['Kastanie', '2580', '1937', '4471', '8124'].filter((s) => JSON.stringify(knowledge).includes(s)),
    small: JSON.stringify(knowledge).length < 9000,
  }).toEqual({ history: true, quote: ['Angebot Gastherme Lindenhofer Str. 38, HH 3. OG'], onCall: ['Marek Nowak', 'Sophie Wendt'], technician: ['Haustechnik Kowalczyk'], secrets: [], small: true })
})

it('a message about no topic still gets what is known about the unit', async () => {
  const knowledge = await knowledgeFor(ANNA, 'Hello, thank you!')
  expect({ topic: knowledge.topic, about: knowledge.about, hasFacts: knowledge.facts.length > 0 }).toEqual({ topic: null, about: 'Lindenhof Loft 31 · Lindenhof back building · Lindenhof · Berlin', hasFacts: true })
})
