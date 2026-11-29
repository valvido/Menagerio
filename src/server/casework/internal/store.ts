// The rows casework reads and writes, in one place. Every function takes the
// event's transaction.
import type { Tx } from '../../postgres/index.ts'
import { NOT_CURRENT_STATES } from '../../sessions/index.ts'

export type ActorRow = { kind: 'guest' | 'agent' | 'colleague' | 'partner' | 'owner' | 'system'; personId?: string }

export type CaseRow = {
  id: string
  /** Null for an unverified contact (the "Can't get in?" chat): no guest conversation. */
  reservation_resource_id: string | null
  status: 'needs_you' | 'in_progress' | 'waiting_on_guest' | 'resolved'
  taken_over_by_id: string | null
  needs_you_reason: string | null
  handover_note: string | null
}

/** The time for the next row an event writes. */
export type Stamp = (() => Date) & {
  /** Every row this event writes from now on is later than `at` (the newest row another server instance wrote). */
  after?: (at: Date | null | undefined) => void
}

/**
 * The row times of one casework instance. Each row is a millisecond after the
 * row written before it, and never earlier than its event's time, so rows keep
 * the order they were written in, also when the clock is frozen
 * (CLOCK_FIXED_AT) or two events carry the same time.
 *
 * That count lives in this process. On several server instances (Vercel
 * starts and ends them freely) each one counts from its own start, so a new
 * instance would stamp its first row with the frozen clock's time again,
 * earlier than rows already written. An event that locks a conversation
 * (lockReservation) therefore reads that conversation's newest row first and
 * writes after it: `after`. The floor is this event's own, not the instance's.
 */
export function createStamps(): (at: string) => Stamp {
  let last = Number.NEGATIVE_INFINITY
  return (at) => {
    const from = new Date(at).getTime()
    let floor = Number.NEGATIVE_INFINITY
    const stamp = () => {
      last = Math.max(from, last + 1)
      floor = Math.max(last, floor + 1)
      return new Date(floor)
    }
    return Object.assign(stamp, {
      after: (newest: Date | null | undefined) => {
        if (newest) floor = Math.max(floor, newest.getTime())
      },
    })
  }
}

/**
 * The case, locked until the transaction ends. Rows are locked "for no key
 * update" everywhere (cases and jobs), so linking a job to a case (a foreign
 * key check) never waits on a lock: a guest message and a job change on the
 * same building job cannot deadlock.
 */
export async function lockCase(tx: Tx, caseId: string, stamp?: Stamp): Promise<CaseRow | undefined> {
  const [row] = await tx<CaseRow[]>`
    select id, reservation_resource_id, status, taken_over_by_id, needs_you_reason, handover_note
    from cases where id = ${caseId} for no key update`
  // With the event's stamp: its rows come after the newest row of the case's conversation (see createStamps).
  if (row && stamp?.after) stamp.after(row.reservation_resource_id ? await newestRowOf(tx, row.reservation_resource_id) : await newestRowOfCase(tx, row.id))
  return row
}

/** The guest's open case (the most recently changed one), locked. */
export async function lockOpenCase(tx: Tx, reservationId: string): Promise<CaseRow | undefined> {
  const [row] = await tx<CaseRow[]>`
    select id, reservation_resource_id, status, taken_over_by_id, needs_you_reason, handover_note
    from cases where reservation_resource_id = ${reservationId} and status <> 'resolved'
    order by updated_at desc, created_at desc limit 1 for no key update`
  return row
}

/**
 * The time of the newest row in one reservation's conversation: its messages
 * and what is on its cases' timelines. Null when there is none. Only rows that
 * casework stamps count: a case's updated_at is the database's own clock (a
 * trigger), which is not the app's when that one is frozen.
 */
export async function newestRowOf(tx: Tx, reservationId: string): Promise<Date | null> {
  const [row] = await tx<{ at: Date | null }[]>`
    select greatest(
      (select max(created_at) from messages where reservation_resource_id = ${reservationId}),
      (select max(e.occurred_at) from events e join cases c on c.id = e.case_id where c.reservation_resource_id = ${reservationId})
    ) as at`
  return row?.at ?? null
}

/** The same for a case without a stay (a building's case): its own rows. */
async function newestRowOfCase(tx: Tx, caseId: string): Promise<Date | null> {
  const [row] = await tx<{ at: Date | null }[]>`
    select greatest(
      (select max(created_at) from messages where case_id = ${caseId}),
      (select max(occurred_at) from events where case_id = ${caseId})
    ) as at`
  return row?.at ?? null
}

/**
 * Serialises every event about one reservation's conversation until the
 * transaction ends. With the event's `stamp`, its rows are written after the
 * conversation's newest row, whichever server instance wrote that one: read
 * under the lock, so no other event on this conversation writes in between.
 */
export async function lockReservation(tx: Tx, reservationId: string, stamp?: Stamp) {
  await tx`select pg_advisory_xact_lock(hashtext(${'reservation:' + reservationId}))`
  stamp?.after?.(await newestRowOf(tx, reservationId))
}

/** Whether a reservation is current on the Berlin date `today` (GLOSSARY: current reservation). */
export async function isCurrentReservation(tx: Tx, reservationId: string, today: string): Promise<boolean> {
  const [row] = await tx`
    select 1 from reservations
    where resource_id = ${reservationId}
      and lifecycle_state <> all(${NOT_CURRENT_STATES as unknown as string[]})
      and departure_date >= ${today}::date`
  return Boolean(row)
}

export async function insertCase(
  tx: Tx,
  input: { reservationId: string; title: string; guestTitle: string; urgency: string; ruleId?: string | null },
  at: Date,
): Promise<string> {
  const [row] = await tx<{ id: string }[]>`
    insert into cases (reservation_resource_id, title, guest_title, urgency, rule_id, created_at, updated_at)
    values (${input.reservationId}, ${input.title}, ${input.guestTitle}, ${input.urgency}, ${input.ruleId ?? null}, ${at}, ${at})
    returning id`
  return row.id
}

export async function insertMessage(
  tx: Tx,
  input: {
    reservationId: string
    caseId: string | null
    author: ActorRow
    authorName?: string | null
    channel?: string
    visibility: 'guest' | 'internal'
    body: string
    draftStatus?: 'open' | null
    draftId?: string | null
    /** Guest messages only: the photos they attached (storage paths). */
    photoPaths?: string[]
  },
  at: Date,
): Promise<string> {
  const [row] = await tx<{ id: string }[]>`
    insert into messages (reservation_resource_id, case_id, author_kind, author_person_id, author_name, channel,
                          visibility, body, draft_status, draft_id, photo_paths, created_at)
    values (${input.reservationId}, ${input.caseId}, ${input.author.kind}, ${input.author.personId ?? null},
            ${input.authorName ?? null}, ${input.channel ?? 'chat'}, ${input.visibility}, ${input.body},
            ${input.draftStatus ?? null}, ${input.draftId ?? null}, ${input.photoPaths ?? []}::text[], ${at})
    returning id::text`
  return row.id
}

/**
 * A timeline row. A guest-visible event carries only its guest line (the
 * database refuses anything else); internal detail goes in an internal event.
 */
export async function insertEvent(
  tx: Tx,
  input: {
    caseId?: string | null
    jobId?: string | null
    kind: string
    actor: ActorRow
  } & (
    | { visibility: 'guest'; guestLine: string }
    | { visibility: 'internal'; summary: string; why?: string | null; ruleId?: string | null; data?: Record<string, unknown> }
  ),
  at: Date,
): Promise<void> {
  const internal = input.visibility === 'internal' ? input : null
  const summary = internal ? internal.summary : input.visibility === 'guest' ? input.guestLine : ''
  await tx`
    insert into events (case_id, job_id, kind, summary, why, actor_kind, actor_person_id, rule_id, visibility, guest_line, data, occurred_at)
    values (${input.caseId ?? null}, ${input.jobId ?? null}, ${input.kind}, ${summary}, ${internal?.why ?? null},
            ${input.actor.kind}, ${input.actor.personId ?? null}, ${internal?.ruleId ?? null}, ${input.visibility},
            ${input.visibility === 'guest' ? input.guestLine : null}, ${tx.json((internal?.data ?? {}) as never)}, ${at})`
}

/** A colleague's first name, as guests see it on messages ("Aylin"). */
export async function firstName(tx: Tx, personId: string): Promise<string | null> {
  const [row] = await tx<{ name: string }[]>`select name from people where id = ${personId}`
  return row ? row.name.split(/\s+/)[0] : null
}
