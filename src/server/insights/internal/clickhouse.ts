// The event log in ClickHouse. One row per timeline event and per message,
// deduplicated by (db, source, id), so shipping a row twice is harmless; db
// keeps the history of a database that was reset apart from the new one.
import { createClient } from '@clickhouse/client'
import type { EventLog, LogRow } from '../index.ts'
import { PERSON_KINDS, STATE_KINDS, startOfBerlinDay } from './overview.ts'

const create = (TABLE: string) => `
  CREATE TABLE IF NOT EXISTS ${TABLE} (
    db          LowCardinality(String),
    source      LowCardinality(String),
    id          String,
    event_id    UInt64,
    case_id     String,
    job_id      String,
    kind        LowCardinality(String),
    actor_kind  LowCardinality(String),
    visibility  LowCardinality(String),
    at          DateTime64(3, 'UTC')
  ) ENGINE = ReplacingMergeTree ORDER BY (db, source, id)`

// Same rules as overviewOf (overview.ts): per case, the latest state event
// wins; a person stepped in when a needs_you or taken_over event or anything
// from a colleague is on the case; first reply is the first guest-visible
// answer at or after the guest's first message.
const overviewSql = (TABLE: string) => `
  WITH per_case AS (
    SELECT
      case_id,
      minIf(at, kind = 'case_opened' AND source = 'event') AS opened,
      countIf(kind = 'case_opened' AND source = 'event') > 0 AS has_opened,
      argMaxIf(kind, (at, event_id), source = 'event' AND kind IN {state_kinds: Array(String)}) AS state,
      maxIf(at, source = 'event' AND kind = 'case_resolved') AS resolved_at,
      countIf((source = 'event' AND kind IN {person_kinds: Array(String)}) OR actor_kind = 'colleague') > 0 AS person,
      minIf(at, source = 'message' AND actor_kind = 'guest') AS first_guest,
      countIf(source = 'message' AND actor_kind = 'guest') > 0 AS has_guest,
      groupArrayIf(at, source = 'message' AND actor_kind IN ('agent', 'colleague') AND visibility = 'guest') AS replies
    FROM ${TABLE} FINAL
    WHERE db = {db: String} AND case_id != '' AND at <= fromUnixTimestamp64Milli({now: Int64})
    GROUP BY case_id
  ),
  facts AS (
    SELECT *,
      arrayMin(arrayFilter(r -> r >= first_guest, replies)) AS first_reply,
      length(arrayFilter(r -> r >= first_guest, replies)) > 0 AS has_reply
    FROM per_case
  )
  SELECT
    countIf(has_opened AND opened >= fromUnixTimestamp64Milli({day: Int64})) AS out_opened,
    countIf(has_opened AND opened >= fromUnixTimestamp64Milli({day: Int64}) AND NOT person) AS out_without_person,
    countIf(state = 'case_resolved' AND resolved_at >= fromUnixTimestamp64Milli({day: Int64})) AS out_resolved,
    countIf(state = 'case_resolved' AND resolved_at >= fromUnixTimestamp64Milli({day: Int64}) AND NOT person) AS out_resolved_without_person,
    countIf(state = 'needs_you') AS out_needs_you,
    quantileExactIf(0.5)(dateDiff('millisecond', first_guest, first_reply) / 1000,
      has_guest AND has_reply AND first_guest >= fromUnixTimestamp64Milli({day24: Int64})) AS out_first_reply_median,
    countIf(has_guest AND has_reply AND first_guest >= fromUnixTimestamp64Milli({day24: Int64})) AS out_first_reply_cases,
    quantileExactIf(0.5)(dateDiff('millisecond', opened, resolved_at) / 60000,
      state = 'case_resolved' AND has_opened AND resolved_at >= fromUnixTimestamp64Milli({week: Int64})) AS out_fix_median,
    countIf(state = 'case_resolved' AND has_opened AND resolved_at >= fromUnixTimestamp64Milli({week: Int64})) AS out_fix_cases
  FROM facts`

type OverviewRow = {
  out_opened: string
  out_without_person: string
  out_resolved: string
  out_resolved_without_person: string
  out_needs_you: string
  out_first_reply_median: number
  out_first_reply_cases: string
  out_fix_median: number
  out_fix_cases: string
}

const toRow = (r: LogRow) => ({
  db: r.db,
  source: r.source,
  id: r.id,
  event_id: r.source === 'event' ? Number(r.id) : 0,
  case_id: r.caseId ?? '',
  job_id: r.jobId ?? '',
  kind: r.kind,
  actor_kind: r.actorKind,
  visibility: r.visibility,
  // DateTime64(3, 'UTC') reads 'YYYY-MM-DD hh:mm:ss.sss' as UTC.
  at: new Date(r.at).toISOString().replace('T', ' ').replace('Z', ''),
})

/** ClickHouse Cloud (or any ClickHouse over HTTP). Creates its table (default menagerio_log) on first use. */
export function clickhouseLog(input: { url: string; username?: string; password?: string; table?: string }): EventLog {
  const TABLE = input.table ?? 'menagerio_log'
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(TABLE)) throw new Error('CLICKHOUSE_TABLE must be letters, digits and _')
  const client = createClient({ url: input.url, username: input.username || 'default', password: input.password ?? '' })
  let ready: Promise<unknown> | null = null
  const table = () => (ready ??= client.command({ query: create(TABLE) }).catch((error) => {
    ready = null
    throw error
  }))

  return {
    name: 'clickhouse',
    async append(rows) {
      if (!rows.length) return
      await table()
      await client.insert({ table: TABLE, values: rows.map(toRow), format: 'JSONEachRow' })
    },
    async lastEventId(db) {
      await table()
      const res = await client.query({
        query: `SELECT max(event_id) AS id FROM ${TABLE} WHERE db = {db: String} AND source = 'event'`,
        query_params: { db },
        format: 'JSONEachRow',
      })
      const [row] = await res.json<{ id: string }>()
      return Number(row?.id ?? 0)
    },
    async messageIds(db) {
      await table()
      const res = await client.query({
        query: `SELECT DISTINCT id FROM ${TABLE} WHERE db = {db: String} AND source = 'message'`,
        query_params: { db },
        format: 'JSONEachRow',
      })
      return new Set((await res.json<{ id: string }>()).map((r) => r.id))
    },
    async overview(now, db) {
      await table()
      const t = now.getTime()
      const res = await client.query({
        query: overviewSql(TABLE),
        query_params: {
          db,
          now: t,
          day: startOfBerlinDay(now).getTime(),
          day24: t - 24 * 3_600_000,
          week: t - 7 * 24 * 3_600_000,
          state_kinds: STATE_KINDS,
          person_kinds: PERSON_KINDS,
        },
        format: 'JSONEachRow',
      })
      const [r] = await res.json<OverviewRow>()
      const n = (v: string | undefined) => Number(v ?? 0)
      const med = (value: number, cases: string) => ({ median: n(cases) > 0 && Number.isFinite(value) ? value : null, cases: n(cases) })
      return {
        at: now.toISOString(),
        today: { opened: n(r?.out_opened), withoutPerson: n(r?.out_without_person), resolved: n(r?.out_resolved), resolvedWithoutPerson: n(r?.out_resolved_without_person) },
        needsYouNow: n(r?.out_needs_you),
        firstReplySeconds: med(r?.out_first_reply_median, r?.out_first_reply_cases),
        timeToFixMinutes: med(r?.out_fix_median, r?.out_fix_cases),
      }
    },
  }
}
