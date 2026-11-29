import { afterAll, describe, expect, it } from 'vitest'
import { scriptedModel } from '../../agent/index.ts'
import { createCasework } from '../../casework/index.ts'
import { ANNA, said } from '../../casework/__tests__/fixtures.ts'
import { createPg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createInsights, memoryLog, overviewOf } from '../index.ts'

// Shipping committed rows from Postgres to the event log, against the local database, rolled back.

const root = createPg()
afterAll(() => root.end())

const shape = (rows: ReturnType<ReturnType<typeof memoryLog>['rows']>, caseId: string) =>
  rows
    .filter((r) => r.caseId === caseId)
    .map((r) => `${r.source} ${r.kind} ${r.actorKind} ${r.visibility}`)
    .sort()

describe('the event log', () => {
  it("gets a case's timeline events and messages once casework has committed, and each row once however often it syncs", () =>
    rolledBack(root, async (pg) => {
      const log = memoryLog()
      const insights = createInsights({ pg, log })
      await insights.sync()
      const outcome = await createCasework({ pg, model: scriptedModel }).handle(said(ANNA, 'The heating is off.', '2026-11-28T10:20:00+01:00'))
      await insights.sync()
      const once = log.rows().length
      await insights.sync()
      expect({ repeat: log.rows().length - once, rows: shape(log.rows(), outcome.changed.cases[0]) }).toEqual({
        repeat: 0,
        rows: [
          // The agent's record of each call it ran (openCase, followRule, followWorkflow, reply): Agent control's action log.
          'event agent_called agent internal',
          'event agent_called agent internal',
          'event agent_called agent internal',
          'event agent_called agent internal',
          'event agent_waiting agent internal',
          'event case_opened agent guest',
          'event case_opened agent internal',
          // The heating technician is booked by email (package 31).
          'event email_sent agent internal',
          'event job_opened agent guest',
          // What the Playbook brain told the agent, one line per decision (package 29).
          'event knowledge_used agent internal',
          'event knowledge_used agent internal',
          'event knowledge_used agent internal',
          'event rule_followed agent internal',
          'event workflow_started agent internal',
          'event workflow_step agent internal',
          'event workflow_step agent internal',
          'message message agent guest',
          'message message guest guest',
        ],
      })
    }))

  it('a fresh log is filled from Postgres on its first sync, so the numbers survive a restart', () =>
    rolledBack(root, async (pg) => {
      const outcome = await createCasework({ pg, model: scriptedModel }).handle(said(ANNA, 'The heating is off.', '2026-11-28T10:20:00+01:00'))
      const log = memoryLog()
      await createInsights({ pg, log }).sync()
      expect(log.rows().some((r) => r.caseId === outcome.changed.cases[0] && r.kind === 'case_opened')).toBe(true)
    }))

  it("after a reset (ids start again at 1) the log still takes this database's rows, and the numbers ignore the old ones", () =>
    rolledBack(root, async (pg) => {
      const log = memoryLog()
      // History of an earlier database build, with ids far ahead of this one.
      await log.append([{ db: 'before-reset', source: 'event', id: '999999999', caseId: 'C-1', jobId: null, kind: 'needs_you', actorKind: 'agent', visibility: 'internal', at: new Date().toISOString() }])
      const insights = createInsights({ pg, log })
      const outcome = await createCasework({ pg, model: scriptedModel }).handle(said(ANNA, 'The heating is off.', '2026-11-28T10:20:00+01:00'))
      await insights.sync()
      const now = new Date()
      const thisDatabase = log.rows().filter((r) => r.db !== 'before-reset')
      const { at: _at, ...numbers } = await insights.overview(now)
      void _at
      const { at: _at2, ...expected } = { ...overviewOf(thisDatabase, now), source: 'memory' as const }
      void _at2
      expect({ shipped: thisDatabase.some((r) => r.caseId === outcome.changed.cases[0]), numbers }).toEqual({ shipped: true, numbers: expected })
    }))
})
