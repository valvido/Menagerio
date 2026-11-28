// Ships what committed in Postgres to the event log: timeline events by id,
// messages by the ids not shipped yet (their times are the events' times, which
// a demo clock can set in the past, so time is no cursor for them). Postgres
// stays the record of what is true now; the log keeps the history for numbers.
// Every row carries the database's identity, because ids start again at 1
// after npm run db:reset.
import type { Pg } from '../../postgres/index.ts'
import type { EventLog, LogRow } from '../index.ts'

/** Ids are handed out before commit, so a lower id can commit after a higher one: re-read this many. */
const EVENT_LOOKBACK = 200
const BATCH = 1000

type Cursor = { db: string; eventId: number; messageIds: Set<string> }

/**
 * The identity of this database build: the cluster's system identifier and
 * the events table's oid, which a reset (migrations run again) changes.
 */
export async function databaseIdentity(pg: Pg): Promise<string> {
  const [row] = await pg.transaction((tx) => tx<{ id: string }[]>`
    select (select system_identifier from pg_control_system())::text || ':' || 'public.events'::regclass::oid::text as id`)
  return row.id
}

/** A shipper that remembers where it stopped; it starts from what the log holds for this database. */
export function createShipper(pg: Pg, log: EventLog) {
  let cursor: Cursor | null = null
  let running: Promise<number> = Promise.resolve(0)

  async function ship(): Promise<number> {
    const db = await databaseIdentity(pg)
    if (cursor?.db !== db) cursor = { db, eventId: await log.lastEventId(db), messageIds: await log.messageIds(db) }
    let shipped = 0
    for (;;) {
      const from = Math.max(0, cursor.eventId - EVENT_LOOKBACK)
      const rows = await pg.transaction((tx) => tx<(Omit<LogRow, 'db'> & { n: number })[]>`
        select 'event' as source, id::text as id, id as n, case_id as "caseId", job_id as "jobId", kind,
               actor_kind::text as "actorKind", visibility::text as visibility, occurred_at as at
        from events where id > ${from} order by id limit ${BATCH}`)
      const fresh = rows.filter((r) => Number(r.n) > cursor!.eventId)
      if (rows.length) await log.append(rows.map((r) => clean(r, db)))
      shipped += fresh.length
      cursor.eventId = Math.max(cursor.eventId, ...rows.map((r) => Number(r.n)))
      if (rows.length < BATCH) break
    }
    const all = await pg.transaction((tx) => tx<Omit<LogRow, 'db'>[]>`
      select 'message' as source, id::text as id, case_id as "caseId", null as "jobId", 'message' as kind,
             author_kind::text as "actorKind", visibility::text as visibility, created_at as at
      from messages where draft_status is null order by created_at`)
    const messages = all.filter((m) => !cursor!.messageIds.has(m.id))
    if (messages.length) {
      await log.append(messages.map((m) => clean(m, db)))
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
    /** The database identity of the last sync (null before the first). */
    database: () => cursor?.db ?? null,
  }
}

function clean(row: Omit<LogRow, 'db'> & { n?: number }, db: string): LogRow {
  return {
    db,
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
