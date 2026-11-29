import { describe, expect, it } from 'vitest'
import { buildBrain } from '../../../../../domain/playbook'
import { IDS, note, repair, world } from '../../../../../domain/playbook/__tests__/world'
import {
  buildEdgeTrace,
  createNeuralField,
  edgeCurve,
  matrixGlyphFor,
  pointOnCurve,
  pointOnTrace,
  selectVisibleLabels,
  stepCamera,
  stepNeuralField,
  triggerBurst,
} from '../neural'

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

describe('organic PCB traces and curves', () => {
  it('bends deterministically off the straight line and interpolates cleanly from start to end', () => {
    const a = { x: 0, y: 0 }
    const b = { x: 100, y: 0 }
    const first = edgeCurve(a, b, 'a|about|b')
    const again = edgeCurve(a, b, 'a|about|b')
    expect({
      deterministic: first.cx === again.cx && first.cy === again.cy,
      bendsOffLine: Math.abs(first.cy) >= 7 && Math.abs(first.cy) <= 48,
      startsAtA: pointOnCurve(a, { x: first.cx, y: first.cy }, b, 0),
      endsAtB: pointOnCurve(a, { x: first.cx, y: first.cy }, b, 1),
    }).toEqual({
      deterministic: true,
      bendsOffLine: true,
      startsAtA: a,
      endsAtB: b,
    })
  })

  it('routes structural PCB traces with rounded 45-degree fillets, a via pad, and exact endpoint sampling', () => {
    const a = { x: 0, y: 0 }
    const b = { x: 140, y: 60 }
    const trace = buildEdgeTrace(a, b, 'u1|part_of|b1', 'pcb')
    expect({
      kind: trace.kind,
      hasVia: trace.via !== null,
      start: pointOnTrace(trace, 0),
      end: pointOnTrace(trace, 1),
      reverseStart: pointOnTrace(trace, 0, true),
      reverseEnd: pointOnTrace(trace, 1, true),
    }).toEqual({
      kind: 'pcb',
      hasVia: true,
      start: a,
      end: b,
      reverseStart: b,
      reverseEnd: a,
    })
  })

  it('escalates stipple matrix glyphs from quiet dots at rest to luminous and fault marks under excitation', () => {
    const idle = matrixGlyphFor(3, 5, 0, 0)
    const hot = matrixGlyphFor(3, 5, 0.9, 1)
    const fault = matrixGlyphFor(3, 5, 0.8, 1, true)
    expect({
      idleQuiet: ['·', ':', '+'].includes(idle),
      hotRich: ['+', '┼', '◇', '◈', '░', '▒', '×', '·'].includes(hot),
      faultAlert: ['×', '┼', '◇', '▒', '·'].includes(fault),
    }).toEqual({ idleQuiet: true, hotRich: true, faultAlert: true })
  })
})

describe('synaptic pulse propagation', () => {
  it('firing a burst excites the origin, logs telemetry, and cascades multi-hop impulses along connected edges', () => {
    const b = sampleBrain()
    const field = createNeuralField(b.nodes, b.edges)
    const launched = triggerBurst(field, IDS.loft31, { hops: 1, maxFanout: 4 })
    const arrivalNodes = new Set<string>()
    let illuminatedEdges = 0
    const fixedRng = () => 0.25

    for (let i = 0; i < 60; i++) {
      stepNeuralField(field, 0.04, { ambient: false, rng: fixedRng })
      for (const [id, level] of field.excitation) if (level > 0.3) arrivalNodes.add(id)
      illuminatedEdges = Math.max(illuminatedEdges, field.edgeExcitation.size)
    }

    expect({
      launched: launched > 0 && launched <= 4,
      excitedOrigin: arrivalNodes.has(IDS.loft31),
      spreadBeyondOrigin: arrivalNodes.size > 1,
      illuminatedEdges: illuminatedEdges > 0,
      loggedEvents: field.recentEvents.length > 0,
    }).toEqual({
      launched: true,
      excitedOrigin: true,
      spreadBeyondOrigin: true,
      illuminatedEdges: true,
      loggedEvents: true,
    })
  })

  it('stayInLit confines a burst to edges inside the selected brief', () => {
    const b = sampleBrain()
    const field = createNeuralField(b.nodes, b.edges)
    const lit = new Set([IDS.loft31, 'kne-boiler', IDS.back])
    triggerBurst(field, IDS.loft31, { lit, stayInLit: true, hops: 0 })
    expect(field.pulses.length > 0 && field.pulses.every((p) => lit.has(p.to))).toBe(true)
  })

  it('spawns ambient thoughts when active and stays quiet when ambient is off', () => {
    const b = sampleBrain()
    const quiet = createNeuralField(b.nodes, b.edges)
    const active = createNeuralField(b.nodes, b.edges)
    for (let i = 0; i < 20; i++) {
      stepNeuralField(quiet, 0.04, { ambient: false, rng: () => 0.1 })
      stepNeuralField(active, 0.04, { ambient: true, rng: () => 0.1 })
    }
    expect({ quietPulses: quiet.pulses.length, activeHasPulses: active.pulses.length > 0 }).toEqual({
      quietPulses: 0,
      activeHasPulses: true,
    })
  })
})

describe('screen-space label collision filter', () => {
  it('keeps higher-priority labels, drops colliding lower-priority ones, and always keeps pinned labels', () => {
    const kept = selectVisibleLabels([
      { id: 'unit', x: 100, y: 100, width: 80, height: 20, priority: 10 },
      { id: 'city', x: 110, y: 102, width: 60, height: 20, priority: 50 },
      { id: 'far', x: 300, y: 100, width: 60, height: 20, priority: 5 },
      { id: 'selected', x: 105, y: 100, width: 70, height: 20, priority: 100, pinned: true },
    ])
    expect(kept.map((l) => l.id)).toEqual(['selected', 'far'])
  })
})

describe('camera smoothing', () => {
  it('eases smoothly toward the target and settles cleanly', () => {
    let cam = { x: 0, y: 0, k: 1 }
    const target = { x: 120, y: -60, k: 2 }
    const first = stepCamera(cam, target, 0.016)
    expect(first.settled).toBe(false)
    expect(first.camera.x).toBeGreaterThan(0)
    expect(first.camera.x).toBeLessThan(target.x)

    let settled = false
    for (let i = 0; i < 80 && !settled; i++) {
      const next = stepCamera(cam, target, 0.03)
      cam = next.camera
      settled = next.settled
    }
    expect({ settled, cam }).toEqual({ settled: true, cam: target })
  })
})
