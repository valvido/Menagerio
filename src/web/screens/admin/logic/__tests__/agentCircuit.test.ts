import { describe, expect, it } from 'vitest'
import { ALL_ON } from '../../../../../domain/agents'
import {
  answerSupervisorQuestion,
  buildCircuitBranches,
  buildDormantHighways,
  circuitCounts,
  routeCircuitBranches,
} from '../agentCircuit'
import { liveCases, type HeldRow } from '../agents'
import { aCase } from './rows'

const HELD: HeldRow = {
  id: 'held-1',
  case_id: 'C-2',
  tool: 'offerCompensation',
  args: { text: '€25 voucher' },
  why: 'above auto limit',
  wake: {},
  status: 'held',
  created_at: '2026-11-28T17:30:00+01:00',
  decided_at: null,
  decided_by_id: null,
}

describe('agentCircuit', () => {
  it('maps live, human-taken-over, and recently solved cases into circuit statuses with counts', () => {
    const cases = [
      aCase({ id: 'C-1', title: 'Lock jammed', status: 'needs_you', handover_note: 'Actuator stalled' }),
      aCase({ id: 'C-2', title: 'Router offline', status: 'in_progress' }),
      aCase({ id: 'C-3', title: 'Wifi question', status: 'in_progress' }),
      aCase({ id: 'C-4', title: 'Late checkout', status: 'resolved', resolved_at: '2026-11-28T17:50:00+01:00' }),
      aCase({ id: 'C-5', title: 'Pet exception', status: 'in_progress', taken_over_by_id: 'staff-1' }),
    ]
    const live = liveCases(cases, [HELD], [], [], ALL_ON.switches)
    const labels = new Map([
      ['C-1', { guest: 'Elena Vasquez', unit: 'Kreuzberg 4B' }],
      ['C-2', { guest: 'Marie Dubois', unit: 'Lindenhof 12' }],
      ['C-3', { guest: 'Giulia Romano', unit: 'Kanalblick 2.1' }],
      ['C-4', { guest: 'Hannah Lindqvist', unit: 'Hofgarten 03' }],
      ['C-5', { guest: 'Sven Larsen', unit: 'Spreeufer 3' }],
    ])

    const branches = buildCircuitBranches({ cases, live, actions: [], labels })
    expect(branches.map((b) => [b.id, b.status])).toEqual([
      ['C-1', 'takeover'],
      ['C-2', 'approval'],
      ['C-3', 'working'],
      ['C-4', 'solved'],
      ['C-5', 'paused'],
    ])
    expect(circuitCounts(branches)).toEqual({
      all: 5,
      takeover: 1,
      approval: 1,
      working: 1,
      solved: 1,
      paused: 1,
    })
  })

  it('routes every active branch and dormant highway using strict octilinear (0°/45°/90°) segments', () => {
    const cases = Array.from({ length: 12 }, (_, i) =>
      aCase({
        id: `C-${i + 1}`,
        title: `Case ${i + 1}`,
        status: i < 2 ? 'needs_you' : i >= 9 ? 'resolved' : 'in_progress',
        taken_over_by_id: i === 8 ? 'staff-1' : null,
      }),
    )
    const live = liveCases(cases, [{ ...HELD, case_id: 'C-3' }, { ...HELD, id: 'held-2', case_id: 'C-4' }], [], [], ALL_ON.switches)
    const labels = new Map(cases.map((c, i) => [c.id, { guest: `Guest ${i + 1}`, unit: `Unit ${i + 1}` }]))
    const branches = buildCircuitBranches({ cases, live, actions: [], labels })
    const routed = routeCircuitBranches(branches)

    expect(routed).toHaveLength(12)
    for (const r of routed) {
      expect(r.pts.length).toBeGreaterThanOrEqual(3)
      for (let i = 1; i < r.pts.length; i++) {
        const dx = Math.abs(r.pts[i].x - r.pts[i - 1].x)
        const dy = Math.abs(r.pts[i].y - r.pts[i - 1].y)
        const isHorizontal = dy < 1e-6
        const isVertical = dx < 1e-6
        const is45Deg = Math.abs(dx - dy) < 1e-6
        expect(isHorizontal || isVertical || is45Deg).toBe(true)
      }
    }

    const dormant = buildDormantHighways()
    expect(dormant.length).toBeGreaterThan(20)
    for (const line of dormant) {
      for (let i = 1; i < line.pts.length; i++) {
        const dx = Math.abs(line.pts[i].x - line.pts[i - 1].x)
        const dy = Math.abs(line.pts[i].y - line.pts[i - 1].y)
        expect(dy < 1e-6 || dx < 1e-6 || Math.abs(dx - dy) < 1e-6).toBe(true)
      }
    }
  })

  it('answers supervisor questions about stuck, held, solved, and named guest branches', () => {
    const cases = [
      aCase({ id: 'C-1', title: 'Lock jammed', status: 'needs_you', handover_note: 'Deadbolt stalled' }),
      aCase({ id: 'C-2', title: 'Router offline', status: 'in_progress' }),
      aCase({ id: 'C-4', title: 'Late checkout', status: 'resolved', resolved_at: '2026-11-28T17:50:00+01:00' }),
    ]
    const live = liveCases(cases, [HELD], [], [], ALL_ON.switches)
    const labels = new Map([
      ['C-1', { guest: 'Elena Vasquez', unit: 'Kreuzberg 4B' }],
      ['C-2', { guest: 'Marie Dubois', unit: 'Lindenhof 12' }],
      ['C-4', { guest: 'Hannah Lindqvist', unit: 'Hofgarten 03' }],
    ])
    const branches = buildCircuitBranches({ cases, live, actions: [], labels })

    expect(answerSupervisorQuestion('Which agents are stuck right now?', branches).caseIds).toEqual(['C-1'])
    expect(answerSupervisorQuestion('What needs my approval?', branches).caseIds).toEqual(['C-2'])
    expect(answerSupervisorQuestion('What has been solved recently?', branches).caseIds).toEqual(['C-4'])
    expect(answerSupervisorQuestion('What is happening with Elena?', branches).caseIds).toEqual(['C-1'])
  })
})
