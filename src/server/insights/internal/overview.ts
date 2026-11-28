// The Overview numbers, worked out from the event log. The in-memory log uses
// this directly; the ClickHouse adapter computes the same in SQL (clickhouse.ts),
// so any change here must be made there too.
import type { InsightsOverview, MedianOver } from '../../../domain/insights/index.ts'
import type { LogRow } from '../index.ts'

/** Timeline kinds that mean Guest Communication stepped in on a case. */
export const PERSON_KINDS = ['needs_you', 'taken_over']
/** Timeline kinds that say where a case stands; the latest one wins. */
export const STATE_KINDS = ['case_opened', 'needs_you', 'taken_over', 'handed_back', 'case_resolved']

const HOUR = 3_600_000

/** Midnight in Berlin on the Berlin date of `at`. */
export function startOfBerlinDay(at: Date): Date {
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
  const utcMidnight = Date.parse(`${date}T00:00:00Z`)
  // Berlin is UTC+1 or UTC+2; take the offset in force at that midnight.
  const offset = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Berlin', timeZoneName: 'longOffset' })
    .formatToParts(new Date(utcMidnight))
    .find((p) => p.type === 'timeZoneName')!
    .value.match(/GMT([+-])(\d{2}):(\d{2})/)
  const minutes = offset ? (offset[1] === '-' ? -1 : 1) * (Number(offset[2]) * 60 + Number(offset[3])) : 60
  return new Date(utcMidnight - minutes * 60_000)
}

/** The middle value; the upper of the two middle ones for an even count (as ClickHouse's quantileExact). */
export function median(values: number[]): MedianOver {
  if (values.length === 0) return { median: null, cases: 0 }
  const sorted = [...values].sort((a, b) => a - b)
  return { median: sorted[Math.floor(sorted.length / 2)], cases: sorted.length }
}

type CaseFacts = {
  opened: number | null
  resolvedAt: number | null
  state: string | null
  stateAt: number
  person: boolean
  firstGuest: number | null
  replies: number[]
}

/** The Overview at `now`, from the log rows. Rows after `now` are ignored. */
export function overviewOf(rows: LogRow[], now: Date): Omit<InsightsOverview, 'source'> {
  const end = now.getTime()
  const cases = new Map<string, CaseFacts>()
  for (const row of rows) {
    const at = Date.parse(row.at)
    if (!row.caseId || at > end) continue
    let c = cases.get(row.caseId)
    if (!c) cases.set(row.caseId, (c = { opened: null, resolvedAt: null, state: null, stateAt: -Infinity, person: false, firstGuest: null, replies: [] }))
    if (row.source === 'event') {
      if (row.kind === 'case_opened') c.opened = c.opened === null ? at : Math.min(c.opened, at)
      if (STATE_KINDS.includes(row.kind) && at >= c.stateAt) {
        c.state = row.kind
        c.stateAt = at
        if (row.kind === 'case_resolved') c.resolvedAt = at
      }
      if (PERSON_KINDS.includes(row.kind)) c.person = true
    } else {
      if (row.actorKind === 'guest') c.firstGuest = c.firstGuest === null ? at : Math.min(c.firstGuest, at)
      if ((row.actorKind === 'agent' || row.actorKind === 'colleague') && row.visibility === 'guest') c.replies.push(at)
    }
    if (row.actorKind === 'colleague') c.person = true
  }

  const dayStart = startOfBerlinDay(now).getTime()
  const today = { opened: 0, withoutPerson: 0, resolved: 0, resolvedWithoutPerson: 0 }
  let needsYouNow = 0
  const firstReplies: number[] = []
  const fixes: number[] = []
  for (const c of cases.values()) {
    if (c.opened !== null && c.opened >= dayStart) {
      today.opened++
      if (!c.person) today.withoutPerson++
    }
    const resolved = c.state === 'case_resolved' ? c.resolvedAt : null
    if (resolved !== null && resolved >= dayStart) {
      today.resolved++
      if (!c.person) today.resolvedWithoutPerson++
    }
    if (c.state === 'needs_you') needsYouNow++
    if (c.firstGuest !== null && c.firstGuest >= end - 24 * HOUR) {
      const reply = Math.min(...c.replies.filter((r) => r >= c.firstGuest!))
      if (Number.isFinite(reply)) firstReplies.push((reply - c.firstGuest) / 1000)
    }
    if (resolved !== null && c.opened !== null && resolved >= end - 7 * 24 * HOUR) fixes.push((resolved - c.opened) / 60_000)
  }
  return { at: now.toISOString(), today, needsYouNow, firstReplySeconds: median(firstReplies), timeToFixMinutes: median(fixes) }
}
