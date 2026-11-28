import type { Clock } from '../../clock/index.ts'

export type AttemptLimits = { maxFailures: number; windowMs: number }

/**
 * Counts failed attempts per key in a sliding window, in memory. A restart
 * forgets them, which is fine for one server process.
 */
export function createAttemptLimiter(limits: AttemptLimits, clock: Clock) {
  const failures = new Map<string, number[]>()

  const recent = (key: string) => {
    const since = clock.now().getTime() - limits.windowMs
    const kept = (failures.get(key) ?? []).filter((t) => t > since)
    if (kept.length) failures.set(key, kept)
    else failures.delete(key)
    return kept
  }

  return {
    /** Milliseconds until the key may try again, or 0 when it may now. */
    retryAfterMs(key: string): number {
      const kept = recent(key)
      if (kept.length < limits.maxFailures) return 0
      return kept[kept.length - limits.maxFailures] + limits.windowMs - clock.now().getTime()
    },
    fail(key: string) {
      failures.set(key, [...recent(key), clock.now().getTime()])
    },
  }
}
