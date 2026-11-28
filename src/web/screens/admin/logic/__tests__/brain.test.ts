import { describe, expect, it } from 'vitest'
import { buildBrain } from '../../../../../domain/playbook'
import { IDS, note, repair, world } from '../../../../../domain/playbook/__tests__/world'
import { layoutBrain, linksOf, litAround, ontologyOf, placeOptions, readsState, visible } from '../brain'

const brain = () =>
  buildBrain(
    world({
      knowledge: [
        note('kne-boiler', 'Loft 31: gas boiler reset', 'F.28: press the reset button.', '2026-11-13T17:22:00+01:00', [IDS.loft31]),
        note('kne-door', 'Studio 11: door and keypad', 'The keypad is outside.', '2026-10-02T14:10:00+02:00', [IDS.studio11]),
        note('kne-rules', 'Lindenhof house manual', 'Quiet hours from 22:00.', '2026-08-19T15:40:00+02:00', [IDS.lindenhof]),
      ],
      cleaningAndRepairs: [repair(1, IDS.loft31, 'No heating, gas boiler shows F.28', '2026-11-12', 'Cleaned the electrode.', ['Haustechnik Kowalczyk'])],
    }),
  )

describe('what the graph shows', () => {
  it('a group switched off takes its nodes and every link to them out', () => {
    const shown = visible(brain(), new Set(['knowledge', 'topic'] as const))
    const ids = new Set(shown.nodes.map((n) => n.id))
    expect({
      notes: ids.has('kne-boiler'),
      places: ids.has(IDS.loft31),
      danglingLinks: shown.edges.filter((e) => !ids.has(e.from) || !ids.has(e.to)),
    }).toEqual({ notes: false, places: true, danglingLinks: [] })
  })

  it('a place lights up its layers, what is known about them and who acts there, and nothing of another unit', () => {
    const lit = litAround(brain(), IDS.loft31)!
    const is = (id: string) => lit.has(id)
    expect({
      layers: [IDS.loft31, IDS.back, IDS.lindenhof, IDS.berlin].every(is),
      ownKnowledge: ['kne-boiler', 'job:1'].every(is),
      inherited: is('kne-rules'),
      acts: [IDS.pmBerlin, IDS.sophie, IDS.owner].every(is),
      otherUnit: is('kne-door') || is(IDS.studio11),
      otherCity: is(IDS.pmVienna) || is(IDS.vienna),
    }).toEqual({ layers: true, ownKnowledge: true, inherited: true, acts: true, otherUnit: false, otherCity: false })
  })

  it('with a topic a place lights up only what is on that topic', () => {
    const lit = litAround(brain(), IDS.loft31, 'heating')!
    expect([lit.has('kne-boiler'), lit.has('kne-rules'), lit.has('topic:heating'), lit.has(IDS.kowalczyk)]).toEqual([true, false, true, true])
  })

  it('an entry lights up what it is linked to, and an unknown id nothing in particular', () => {
    const b = brain()
    expect({
      note: [...litAround(b, 'kne-boiler')!].sort(),
      unknown: litAround(b, 'kne-gone'),
      nothing: litAround(b, null),
    }).toEqual({ note: [IDS.sophie, 'kne-boiler', 'topic:heating', IDS.loft31].sort(), unknown: null, nothing: null })
  })

  it('lists the places as the tree reads: city, property, building, unit', () => {
    const labels = placeOptions(brain()).map((o) => o.label.replaceAll(' ', '> '))
    expect(labels.slice(0, 6)).toEqual(['Berlin', '> Kanalblick', '> > Kanalblick building', '> > > Kanalblick Loft', '> > > Kanalblick Work and Stay', '> Lindenhof'])
  })

  it('groups an entry’s links by kind and direction', () => {
    const links = linksOf(brain(), 'job:1').map((l) => [l.rel, l.outgoing, l.nodes.map((n) => n.id)])
    expect(links).toEqual([
      ['about', true, [IDS.loft31]],
      ['done_by', true, [IDS.kowalczyk]],
      ['on_topic', true, ['topic:heating']],
    ])
  })
})

describe('the ontology with what the brain holds', () => {
  it('counts entries per class, a group with all its kinds, and links per kind of link', () => {
    const b = brain()
    const ontology = ontologyOf(b)
    const group = (id: string) => ontology.groups.find((g) => g.id === id)!.classes.map((c) => [c.id, c.depth, c.count])
    const relation = (id: string) => ontology.relations.find((r) => r.id === id)
    expect({
      places: group('place'),
      knowledgeTotal: group('knowledge')[0][2] === b.nodes.filter((n) => ['fact', 'note', 'history', 'notice'].includes(n.class)).length,
      everyClassOnce: ontology.groups.flatMap((g) => g.classes.map((c) => c.id)).sort().join() === [...new Set(ontology.groups.flatMap((g) => g.classes.map((c) => c.id)))].sort().join(),
      doneBy: [relation('done_by')?.count, relation('done_by')?.inferred],
      newerThan: [relation('newer_than')?.count, relation('newer_than')?.inferred],
      heating: ontology.topics.find((t) => t.id === 'heating')?.count === b.edges.filter((e) => e.rel === 'on_topic' && e.to === 'topic:heating').length,
      unusedTopic: ontology.topics.find((t) => t.id === 'pests')?.count,
    }).toEqual({
      places: [
        ['place', 0, 14],
        ['city', 1, 2],
        ['property', 1, 3],
        ['building', 1, 4],
        ['unit', 1, 5],
      ],
      knowledgeTotal: true,
      everyClassOnce: true,
      doneBy: [1, false],
      newerThan: [0, true],
      heating: true,
      unusedTopic: 0,
    })
  })
})

describe('where the nodes sit', () => {
  it('the same graph always gives the same picture, with every node on its own spot', () => {
    const b = brain()
    const first = layoutBrain(b.nodes, b.edges)
    const again = layoutBrain(b.nodes, b.edges)
    const spots = new Set([...first.values()].map((p) => `${p.x},${p.y}`))
    expect({
      same: JSON.stringify([...first]) === JSON.stringify([...again]),
      everyNodePlaced: first.size === b.nodes.length && [...first.values()].every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)),
      overlapping: b.nodes.length - spots.size,
    }).toEqual({ same: true, everyNodePlaced: true, overlapping: 0 })
  })
})

describe('when the brain can be built from the reads', () => {
  const read = (table: string, loading = false, error: string | null = null) => ({ table, loading, error })

  it.each([
    ['the first load is still running', [read('units', true), read('knowledge')], false, { ready: false, error: null }],
    ['every table has answered', [read('units'), read('knowledge')], false, { ready: true, error: null }],
    ['a reload runs after the brain was built once: it stays', [read('units', true), read('knowledge')], true, { ready: true, error: null }],
    ['one table failed: no brain from half the data, and the table is named', [read('units'), read('knowledge', false, 'relation "public.knowledge" does not exist')], true, { ready: false, error: 'knowledge: relation "public.knowledge" does not exist' }],
  ])('%s', (_, reads, builtBefore, expected) => {
    expect(readsState(reads, builtBefore)).toEqual(expected)
  })
})
