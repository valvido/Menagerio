import { afterAll, describe, expect, it } from 'vitest'
import { scriptedModel } from '../../agent/index.ts'
import { createCasework } from '../../casework/index.ts'
import { ANNA, said } from '../../casework/__tests__/fixtures.ts'
import { createPg } from '../../postgres/index.ts'
import { rolledBack } from '../../postgres/testing.ts'
import { createInsights, memoryLog } from '../index.ts'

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
          'event case_opened agent guest',
          'event case_opened agent internal',
          'event job_opened agent guest',
          'event rule_followed agent internal',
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
})
