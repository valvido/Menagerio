import { describe, expect, it } from 'vitest'
import { buildBrain } from '../../../../../domain/playbook'
import { IDS, note, repair, world } from '../../../../../domain/playbook/__tests__/world'
import { buildOntologyBlueprint, relationsForPillar } from '../ontologyDiagram'

const sampleBrain = () =>
  buildBrain(
    world({
      knowledge: [
        note('kne-boiler', 'Loft 31: gas boiler reset', 'F.28: press the reset button.', '2026-11-13T17:22:00+01:00', [IDS.loft31]),
        note('kne-rules', 'Lindenhof house manual', 'Quiet hours from 22:00.', '2026-08-19T15:40:00+02:00', [IDS.lindenhof]),
      ],
      cleaningAndRepairs: [repair(1, IDS.loft31, 'No heating, gas boiler shows F.28', '2026-11-12', 'Cleaned the electrode.', ['Haustechnik Kowalczyk'])],
    }),
  )

describe('the simplified ontology blueprint', () => {
  it('maps the ontology into 6 pillars, separates self-check arcs, and sorts busiest topics first', () => {
    const b = sampleBrain()
    const bp = buildOntologyBlueprint(b)

    expect({
      pillarIds: bp.pillars.map((p) => p.id),
      hasInferredRelations: bp.inferredRelations.map((r) => r.id).sort(),
      hasSelfCheckArc: bp.arcs.some((a) => a.inferred && a.selfLoop && a.from === 'knowledge'),
      noRegexAsterisksInPreview: bp.topics.every((t) => t.previewWords.every((w) => !w.includes('*'))),
      sortedByCountDescending: bp.topics.every((t, i) => i === 0 || bp.topics[i - 1].count >= t.count),
      countsMatchBrain: bp.entryCount === b.nodes.length && bp.linkCount === b.edges.length,
    }).toEqual({
      pillarIds: ['place', 'knowledge', 'actor', 'topic', 'equipment', 'guidance'],
      hasInferredRelations: ['disagrees_with', 'newer_than'],
      hasSelfCheckArc: true,
      noRegexAsterisksInPreview: true,
      sortedByCountDescending: true,
      countsMatchBrain: true,
    })
  })

  it('lists outgoing, incoming and internal relations for a chosen pillar without duplicates', () => {
    const bp = buildOntologyBlueprint(sampleBrain())
    const placeLinks = relationsForPillar(bp, 'place')

    expect({
      internal: placeLinks.internal.map((r) => r.id),
      outgoing: placeLinks.outgoing.map((r) => r.id),
      incoming: placeLinks.incoming.map((r) => r.id).sort(),
    }).toEqual({
      internal: ['part_of'],
      outgoing: ['has'],
      incoming: ['about', 'manages', 'owns', 'serves'],
    })
  })
})
