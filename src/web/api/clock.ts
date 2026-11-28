// The server's clock, as the screens see it. In a demo the server's clock is
// fixed (CLOCK_FIXED_AT) and the world player moves it, so due times and
// overdue jobs are counted from the server's time, never the browser's.

/** One reading of GET /api/clock, and when (browser ms) it was read. */
export type ClockSample = { now: string; moving: boolean; at: number }

/** The server's time now: a fixed clock stands still, a moving one moves on with the time passed since the reading. */
export function serverTime(sample: ClockSample | null, browserNow: number): Date {
  if (!sample) return new Date(browserNow)
  const read = Date.parse(sample.now)
  return new Date(sample.moving ? read + (browserNow - sample.at) : read)
}

/** Reads GET /api/clock. Null when the server does not answer. */
export async function readClock(fetcher: (url: string) => Promise<Response>, browserNow: () => number): Promise<ClockSample | null> {
  try {
    const res = await fetcher('/api/clock')
    if (!res.ok) return null
    const body = (await res.json()) as { now?: unknown; moving?: unknown }
    if (typeof body.now !== 'string' || Number.isNaN(Date.parse(body.now))) return null
    return { now: body.now, moving: body.moving === true, at: browserNow() }
  } catch {
    return null
  }
}

/** Fired on window when something moved the server's clock (the demo's world player), so screens read it again at once. */
export const CLOCK_MOVED = 'menagerio:clock-moved'
