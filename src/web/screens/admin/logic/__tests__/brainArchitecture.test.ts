import { describe, expect, it } from 'vitest'
import { buildBrain } from '../../../../../domain/playbook'
import { IDS, note, repair, unitWith, world } from '../../../../../domain/playbook/__tests__/world'
import {
  answerBrainQuestion,
  brainStarterPrompts,
  buildBrainArchitecture,
  filterSectorEntries,
} from '../brainArchitecture'

const sampleBrain = () =>
  buildBrain(
    world({
      units: [
        unitWith(IDS.kanalLoft, {
          equipmentAndAmenities: [
            { resourceId: 'ame-washer', name: 'Washing machine', status: 'out_of_order', statusNote: 'Drum does not spin.' },
            { resourceId: 'ame-router', name: 'Router', status: 'operational', notes: 'FRITZ!Box in hallway' },
          ],
        }),
      ],
      knowledge: [
        note('kne-boiler', 'Loft 31: gas boiler reset', 'F.28: press the reset button.', '2026-11-13T17:22:00+01:00', [IDS.loft31]),
        note('kne-rules', 'Lindenhof house manual', 'Quiet hours from 22:00.', '2026-08-19T15:40:00+02:00', [IDS.lindenhof]),
      ],
      cleaningAndRepairs: [repair(1, IDS.loft31, 'No heating, gas boiler shows F.28', '2026-11-12', 'The boiler is from 2009.', ['Haustechnik Kowalczyk'])],
    }),
  )

describe('3D architectural Brain layout', () => {
  it('places every node inside its logical sector deck with zero overlapping sectors and non-empty sub-bays', () => {
    const b = sampleBrain()
    const arch = buildBrainArchitecture(b)

    // Verify no two sector decks overlap on the obsidian board
    let sectorOverlaps = 0
    for (let i = 0; i < arch.sectors.length; i++) {
      for (let j = i + 1; j < arch.sectors.length; j++) {
        const a = arch.sectors[i]
        const c = arch.sectors[j]
        if (a.x0 < c.x1 && a.x1 > c.x0 && a.y0 < c.y1 && a.y1 > c.y0) sectorOverlaps++
      }
    }

    // Verify every node sits strictly inside its own sector deck rectangle
    let outOfBounds = 0
    for (const node of b.nodes) {
      const p = arch.placed.get(node.id)
      if (!p) {
        outOfBounds++
        continue
      }
      const sec = arch.sectorById.get(p.group)!
      if (p.board.x < sec.x0 || p.board.x > sec.x1 || p.board.y < sec.y0 || p.board.y > sec.y1) outOfBounds++
    }

    expect({
      sectorCount: arch.sectors.length,
      allPlaced: arch.placed.size === b.nodes.length,
      sectorOverlaps,
      outOfBounds,
      knowledgeBays: arch.sectorById.get('knowledge')!.bays.map((bay) => bay.label),
      placeCityBays: arch.sectorById.get('place')!.bays.map((bay) => bay.label),
      primaryCoreBuses: arch.buses.filter((bus) => bus.primary).length,
      equipmentAlerts: arch.sectorById.get('equipment')!.alertCount,
    }).toEqual({
      sectorCount: 6,
      allPlaced: true,
      sectorOverlaps: 0,
      outOfBounds: 0,
      knowledgeBays: ['Team notes', 'Place facts', 'Past jobs', 'Ops mailbox'],
      placeCityBays: ['Berlin', 'Vienna'],
      primaryCoreBuses: 6,
      equipmentAlerts: 1,
    })
  })

  it('filters entries inside a sector by sub-class, search query, and alert status', () => {
    const b = sampleBrain()
    const notesOnly = filterSectorEntries(b, 'knowledge', { cls: 'note' })
    const boilerSearch = filterSectorEntries(b, 'knowledge', { query: 'boiler' })
    const brokenGear = filterSectorEntries(b, 'equipment', { alertsOnly: true })

    expect({
      notesClasses: [...new Set(notesOnly.map((n) => n.class))],
      boilerIds: boilerSearch.map((n) => n.id).sort(),
      brokenIds: brokenGear.map((n) => n.id),
    }).toEqual({
      notesClasses: ['note'],
      boilerIds: [`${IDS.back}#notes`, 'job:1', 'kne-boiler', `${IDS.loft31}#heating`].sort(),
      brokenIds: ['ame-washer'],
    })
  })
})

describe('Ask the AI Brain query engine', () => {
  it('generates context-aware starter prompts and answers conflicts, equipment, place briefs, and on-call queries', () => {
    const b = sampleBrain()
    const starters = brainStarterPrompts(b)
    const checksAns = answerBrainQuestion('What needs checking right now?', b)
    const gearAns = answerBrainQuestion('Which equipment is out of order?', b)
    const placeAns = answerBrainQuestion('What does the AI know about heating in Lindenhof Loft 31?', b)
    const onCallAns = answerBrainQuestion('Who is on call right now?', b)

    expect({
      hasCheckStarter: starters.includes('What needs checking right now?'),
      checksMentionsWasher: checksAns.text.includes('Washing machine') && checksAns.nodeIds.includes('ame-washer'),
      gearFindsWasher: gearAns.jumps.some((j) => j.id === 'ame-washer'),
      placeBriefIlluminatesLoftAndNote: placeAns.nodeIds.includes(IDS.loft31) && placeAns.nodeIds.includes('kne-boiler'),
      onCallFindsSophie: onCallAns.nodeIds.includes(IDS.sophie),
    }).toEqual({
      hasCheckStarter: true,
      checksMentionsWasher: true,
      gearFindsWasher: true,
      placeBriefIlluminatesLoftAndNote: true,
      onCallFindsSophie: true,
    })
  })
})
