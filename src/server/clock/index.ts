// Time, as a seam: the app reads the system clock, tests and demos fix it.

export type Clock = { now(): Date }

export const systemClock: Clock = { now: () => new Date() }

/** The moment Arbio's data pack was taken: Saturday 28 November 2026, 10:00 in Berlin. */
export const SNAPSHOT = new Date('2026-11-28T10:00:00+01:00')

/** A clock that stands still until it is moved. */
export function fixedClock(at: Date | string = SNAPSHOT) {
  let current = new Date(at)
  return {
    now: () => new Date(current),
    set(to: Date | string) {
      current = new Date(to)
    },
    advance(ms: number) {
      current = new Date(current.getTime() + ms)
    },
  }
}

export type FixedClock = ReturnType<typeof fixedClock>

/** The calendar date (YYYY-MM-DD) in Berlin at a moment. Arbio's units are all on Berlin time. */
export function berlinDate(at: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at)
}
