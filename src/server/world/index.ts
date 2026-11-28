// The world player: the adapter for everything we have no connection to.
// It plays the timed rows of Arbio's situations (data/SITUATIONS.md, S01 and
// S02) into casework in time order, as the real sources would send them: a
// lock's report first changes the simulated lock, then goes to casework as
// device.reported; a guest's message as guest.said; a call or email from an
// outside company as partner.reported. It moves the server's clock to each
// row's time, so the demo's evening happens at the evening's time.
//
// Each row is one event id (`world:<row id>`), so casework handles it once:
// playing it twice in one day changes nothing. A reset forgets which events
// were handled, so after one the day plays again.
import type { CaseEvent, CaseOutcome } from '../../domain/events/index.ts'
import type { Casework } from '../casework/index.ts'
import { SNAPSHOT, type Clock } from '../clock/index.ts'
import type { SimulatedLocks } from '../locks/index.ts'
import type { WorldFacts } from './internal/facts.ts'
import { SCRIPT, type Situation, type WorldRow } from './internal/script.ts'
import type { SeededDay } from './internal/seeded-day.ts'

export { databaseFacts, type Target, type WorldFacts } from './internal/facts.ts'
export { databaseSeededDay, type SeededDay } from './internal/seeded-day.ts'
export { ANNA_CALL, SCRIPT, SCRIPTED_PHRASES, type Condition, type Happening, type Situation, type WorldRow } from './internal/script.ts'

export type RowSummary = { id: string; situation: Situation; at: string; what: string }

export type Played = RowSummary & (
  | { result: 'played'; outcome: CaseOutcome }
  /** Its "If …" did not hold, or nobody it is about has a case. */
  | { result: 'skipped'; why: string }
)

export type WorldState = { now: string; played: Played[]; upcoming: RowSummary[] }

export type World = {
  state(): WorldState
  /** Plays the next row (of one situation, if given). Null when none is left. */
  next(options?: { situation?: Situation }): Promise<Played | null>
  /** Plays every row up to and including `until`, in time order, then sets the clock to `until`. */
  playUntil(until: Date, options?: { situation?: Situation }): Promise<Played[]>
  /**
   * A clean day: nothing played, the locks as before, the clock back at the
   * start, and (with `day`) Menagerio's data back as seeded, so the
   * situations can be played again.
   */
  reset(): Promise<WorldState>
}

/** A clock the world can move; without `set` the rows still carry their own times. */
export type WorldClock = Clock & { set?(at: Date | string): void }

const summary = (row: WorldRow): RowSummary => ({ id: row.id, situation: row.situation, at: new Date(row.at).toISOString(), what: row.what })

export function createWorld(deps: {
  casework: Pick<Casework, 'handle'>
  locks: Pick<SimulatedLocks, 'play' | 'reset'>
  clock: WorldClock
  facts: WorldFacts
  /** Puts the database's day back as seeded on reset; without it casework keeps what it did. */
  day?: SeededDay
  script?: WorldRow[]
  /** Where reset puts the clock: the snapshot, Sat 28 Nov 2026 10:00 in Berlin. */
  start?: Date
  /**
   * Awaited between two rows of one playUntil. The server waits a little: played at full speed,
   * a stretch of rows writes more than Realtime passes on per second (100 locally), and Realtime
   * then stops sending changes to the screens for about 30 seconds.
   */
  pause?: () => Promise<void>
}): World {
  const { casework, locks, clock, facts } = deps
  // Time order; rows at the same time keep the script's order.
  const rows = (deps.script ?? SCRIPT).map((row, i) => ({ row, i })).sort((a, b) => Date.parse(a.row.at) - Date.parse(b.row.at) || a.i - b.i).map((r) => r.row)
  const played: Played[] = []
  const done = new Set<string>()

  const moveClockTo = (at: Date) => {
    if (clock.set && at > clock.now()) clock.set(at)
  }

  async function eventFor(row: WorldRow, at: Date): Promise<CaseEvent | { skip: string }> {
    const base = { id: `world:${row.id}`, at: at.toISOString() }
    const h = row.happen
    switch (h.kind) {
      case 'device':
        await locks.play(h.lockId, h.report)
        return { ...base, actor: { kind: 'system', source: 'lock' }, type: 'device.reported', lockId: h.lockId, report: h.report }
      case 'guest':
        return { ...base, actor: { kind: 'guest', reservationId: h.reservationId }, type: 'guest.said', reservationId: h.reservationId, text: h.text, channel: h.channel ?? 'chat' }
      case 'partner': {
        const target = await facts.target(h.about.reservationId, h.about.job)
        if (!target.caseId && !target.jobId) return { skip: 'nobody it is about has an open case' }
        return {
          ...base,
          actor: { kind: 'partner', personId: h.personId },
          type: 'partner.reported',
          ...(target.jobId ? { jobId: target.jobId } : {}),
          ...(target.caseId ? { caseId: target.caseId } : {}),
          from: h.from,
          channel: h.channel,
          text: h.text,
        }
      }
    }
  }

  async function play(row: WorldRow): Promise<Played> {
    done.add(row.id)
    const at = new Date(row.at)
    moveClockTo(at)
    const about = row.happen.kind === 'device' ? null : row.happen.kind === 'guest' ? { reservationId: row.happen.reservationId } : row.happen.about
    let result: Played
    if (row.onlyIf && !(about && (await facts.holds(row.onlyIf, about, at)))) {
      result = { ...summary(row), result: 'skipped', why: `only if ${row.onlyIf.replaceAll('_', ' ')}` }
    } else {
      const event = await eventFor(row, at)
      result = 'skip' in event ? { ...summary(row), result: 'skipped', why: event.skip } : { ...summary(row), result: 'played', outcome: await casework.handle(event) }
    }
    played.push(result)
    return result
  }

  const remaining = (situation?: Situation) => rows.filter((r) => !done.has(r.id) && (!situation || r.situation === situation))
  // One play at a time: two clicks on "next" play two rows, never the same one twice.
  let queue: Promise<unknown> = Promise.resolve()
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = queue.then(fn, fn)
    queue = run.catch(() => {})
    return run
  }

  return {
    state: () => ({ now: clock.now().toISOString(), played: [...played], upcoming: remaining().map(summary) }),
    next: (options = {}) =>
      serial(async () => {
        const [row] = remaining(options.situation)
        return row ? play(row) : null
      }),
    playUntil: (until, options = {}) =>
      serial(async () => {
        const out: Played[] = []
        for (const row of remaining(options.situation)) {
          if (new Date(row.at) > until) break
          if (out.length) await deps.pause?.()
          out.push(await play(row))
        }
        moveClockTo(until)
        return out
      }),
    reset: () =>
      serial(async () => {
        // The database first: when it fails, nothing is reset and the error says why.
        await deps.day?.restore()
        played.length = 0
        done.clear()
        await locks.reset()
        // Again after the locks: what this server remembers of them is older than the seed when it restarted mid-run.
        await deps.day?.restore()
        clock.set?.(deps.start ?? SNAPSHOT)
        return { now: clock.now().toISOString(), played: [], upcoming: rows.map(summary) }
      }),
  }
}
