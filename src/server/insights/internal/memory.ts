import type { EventLog, LogRow } from '../index.ts'
import { overviewOf } from './overview.ts'

/** The event log in the server's memory, for tests and for running without ClickHouse. Lost on restart; sync refills it from Postgres. */
export function memoryLog(): EventLog & { rows(): LogRow[] } {
  const byKey = new Map<string, LogRow>()
  return {
    name: 'memory',
    rows: () => [...byKey.values()],
    async append(rows) {
      for (const row of rows) byKey.set(`${row.db}:${row.source}:${row.id}`, row)
    },
    async lastEventId(db) {
      let max = 0
      for (const row of byKey.values()) if (row.db === db && row.source === 'event') max = Math.max(max, Number(row.id))
      return max
    },
    async messageIds(db) {
      return new Set([...byKey.values()].filter((r) => r.db === db && r.source === 'message').map((r) => r.id))
    },
    async overview(now, db) {
      return overviewOf([...byKey.values()].filter((r) => r.db === db), now)
    },
  }
}
