// Insights: every timeline event and message, kept in an event log for the
// numbers on the admin Overview. Real adapter: ClickHouse, when CLICKHOUSE_URL
// is set. Fake: an in-memory log the server refills from Postgres at start, so
// the Overview shows real numbers locally too.
import type { InsightsOverview } from '../../domain/insights/index.ts'
import type { Pg } from '../postgres/index.ts'
import { clickhouseLog } from './internal/clickhouse.ts'
import { memoryLog } from './internal/memory.ts'
import { createShipper } from './internal/sync.ts'

export { clickhouseLog } from './internal/clickhouse.ts'
export { memoryLog } from './internal/memory.ts'
export { overviewOf, startOfBerlinDay } from './internal/overview.ts'

/** One row of the log: a timeline event (id = events.id) or a message (id = messages.id, kind 'message'). */
export type LogRow = {
  /** Which database build the row comes from (see databaseIdentity): ids restart after a db:reset. */
  db: string
  source: 'event' | 'message'
  id: string
  caseId: string | null
  jobId: string | null
  kind: string
  /** guest, agent, colleague, partner or system */
  actorKind: string
  visibility: 'guest' | 'internal'
  /** ISO time */
  at: string
}

/** The seam: where the log lives. */
export type EventLog = {
  name: 'clickhouse' | 'memory'
  /** Adds rows; a row with the same db, source and id replaces the earlier one. */
  append(rows: LogRow[]): Promise<void>
  /** The highest timeline event id held for this database, 0 when none. */
  lastEventId(db: string): Promise<number>
  /** The ids of the messages held for this database. */
  messageIds(db: string): Promise<Set<string>>
  /** The Overview from this database's rows only. */
  overview(now: Date, db: string): Promise<Omit<InsightsOverview, 'source'>>
}

export type Insights = {
  /**
   * Ships what committed in Postgres since the last call to the log. Call it
   * after casework commits, and now and then for writes from elsewhere. Runs
   * one at a time; answers how many rows it shipped. Throws when Postgres or
   * the log fails (the next call catches up).
   */
  sync(): Promise<number>
  /** The Overview numbers at `now`, after shipping what is new. */
  overview(now: Date): Promise<InsightsOverview>
}

export function createInsights(deps: { pg: Pg; log: EventLog }): Insights {
  const shipper = createShipper(deps.pg, deps.log)
  return {
    sync: shipper.sync,
    async overview(now) {
      await shipper.sync()
      return { ...(await deps.log.overview(now, shipper.database()!)), source: deps.log.name }
    },
  }
}

/** ClickHouse when CLICKHOUSE_URL is set (table CLICKHOUSE_TABLE, default menagerio_log), the in-memory log otherwise. */
export function eventLogFromEnv(env: NodeJS.ProcessEnv = process.env): EventLog {
  return env.CLICKHOUSE_URL
    ? clickhouseLog({ url: env.CLICKHOUSE_URL, username: env.CLICKHOUSE_USER, password: env.CLICKHOUSE_PASSWORD, table: env.CLICKHOUSE_TABLE || undefined })
    : memoryLog()
}
