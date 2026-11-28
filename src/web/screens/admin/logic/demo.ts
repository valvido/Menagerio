// The demo control for the world player (design gap "Replaying the day"):
// what was played, what comes next, and where it can play until. Pure, no React.
// The shapes mirror GET /api/world (src/server/routes/world.ts).

export type Situation = 'S01' | 'S02'
export type WorldRow = { id: string; situation: Situation; at: string; what: string }
export type PlayedRow = WorldRow & { result: 'played' | 'skipped'; why?: string }
export type WorldState = { now: string; played: PlayedRow[]; upcoming: WorldRow[] }

export type DemoView = {
  now: string
  /** The row played last, or null before the first. */
  last: PlayedRow | null
  /** The row "Play next event" plays, or null when none is left. */
  next: WorldRow | null
  upcoming: WorldRow[]
  /** Played rows, newest first. */
  played: PlayedRow[]
  /** The times "Play until" offers: each upcoming time once, in time order, with what happens then. */
  stops: { at: string; what: string }[]
}

export function demoView(state: WorldState, situation: Situation | 'all'): DemoView {
  const upcoming = state.upcoming.filter((r) => situation === 'all' || r.situation === situation)
  const stops: DemoView['stops'] = []
  for (const r of upcoming) {
    const same = stops.find((s) => s.at === r.at)
    if (same) same.what = `${same.what} · ${r.what}`
    else stops.push({ at: r.at, what: r.what })
  }
  return {
    now: state.now,
    last: state.played.at(-1) ?? null,
    next: upcoming[0] ?? null,
    upcoming,
    played: [...state.played].reverse(),
    stops,
  }
}

/** The time "Play until" plays to: the one picked while it is still ahead, else the next stop ('' when none is left). */
export function stopToPlay(stops: DemoView['stops'], picked: string): string {
  return stops.some((s) => s.at === picked) ? picked : (stops[0]?.at ?? '')
}
