// Ships what committed in Postgres to the event log: timeline events by id,
// messages by the ids not shipped yet (their times are the events' times, which
// a demo clock can set in the past, so time is no cursor for them). Postgres stays the record of what is true now; the log
// keeps the history for numbers.
import type { Pg } from '../../postgres/index.ts'
import type { EventLog, LogRow } from '../index.ts'

/** Ids are handed out before commit, so a lower id can commit after a higher one: re-read this many. */
const EVENT_LOOKBACK = 200
const BATCH = 1000

type Cursor = { eventId: number; messageIds: Set<string> }

/** A shipper that remembers where it stopped; the first run starts from what the log already holds. */
export function createShipper(pg: Pg, log: EventLog) {
  let cursor: Cursor | null = null
  let running: Promise<number> = Promise.resolve(0)

  async function ship(): Promise<number> {
    cursor ??= { eventId: await log.lastEventId(), messageIds: await log.messageIds() }
    let shipped = 0
    for (;;) {
      const from = Math.max(0, cursor.eventId - EVENT_LOOKBACK)
      const rows = await pg.transaction((tx) => tx<(LogRow & { n: number })[]>`
        select 'event' as source, id::text as id, id as n, case_id as "caseId", job_id as "jobId", kind,
               actor_kind::text as "actorKind", visibility::text as visibility, occurred_at as at
        from events where id > ${from} order by id limit ${BATCH}`)
      const fresh = rows.filter((r) => Number(r.n) > cursor!.eventId)
      if (rows.length) await log.append(rows.map(clean))
      shipped += fresh.length
      cursor.eventId = Math.max(cursor.eventId, ...rows.map((r) => Number(r.n)))
      if (rows.length < BATCH) break
    }
    const all = await pg.transaction((tx) => tx<LogRow[]>`
      select 'message' as source, id::text as id, case_id as "caseId", null as "jobId", 'message' as kind,
             author_kind::text as "actorKind", visibility::text as visibility, created_at as at
      from messages where draft_status is null order by created_at`)
    const messages = all.filter((m) => !cursor!.messageIds.has(m.id))
    if (messages.length) {
      await log.append(messages.map(clean))
      for (const m of messages) cursor.messageIds.add(m.id)
    }
    return shipped + messages.length
  }

  return {
    /** Ships what is new; runs one at a time, a call while one runs waits for it and runs again. */
    sync(): Promise<number> {
      running = running.catch(() => 0).then(ship)
      return running
    },
  }
}

function clean(row: LogRow & { n?: number }): LogRow {
  return {
    source: row.source,
    id: row.id,
    caseId: row.caseId ?? null,
    jobId: row.jobId ?? null,
    kind: row.kind,
    actorKind: row.actorKind,
    visibility: row.visibility,
    at: new Date(row.at).toISOString(),
  }
}
