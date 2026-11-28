import { describe, expect, it } from 'vitest'
import { buildBrain } from '../../../../../domain/playbook'
import { IDS, note, repair, world } from '../../../../../domain/playbook/__tests__/world'
import { layoutBrain, linksOf, litAround, placeOptions, visible } from '../brain'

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
