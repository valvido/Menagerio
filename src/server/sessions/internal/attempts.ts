import type { Clock } from '../../clock/index.ts'

export type AttemptLimits = { maxFailures: number; windowMs: number }

/**
 * Counts attempts per key in a sliding window, in memory. An attempt counts
 * from the moment it starts, so parallel requests cannot all slip past the
 * check while the first is still waiting on the database; a success clears the
 * key. A restart forgets everything, which is fine for one server process.
 */
export function createAttemptLimiter(limits: AttemptLimits, clock: Clock) {
  const attempts = new Map<string, number[]>()

  const recent = (key: string, now: number) => {
    const kept = (attempts.get(key) ?? []).filter((t) => t > now - limits.windowMs)
    if (kept.length) attempts.set(key, kept)
    else attempts.delete(key)
    return kept
  }

  return {
    /**
     * Starts an attempt. Returns 0 and counts it when the key may try, or the
     * milliseconds until it may try again (nothing counted).
     */
    begin(key: string): number {
      const now = clock.now().getTime()
      // Forget keys that went quiet, so the map stays small.
      if (attempts.size > 1000) for (const k of [...attempts.keys()]) recent(k, now)
      const kept = recent(key, now)
      if (kept.length >= limits.maxFailures) {
        return kept[kept.length - limits.maxFailures] + limits.windowMs - now
      }
      attempts.set(key, [...kept, now])
      return 0
    },
    /** The attempt succeeded: the key starts afresh. */
    succeeded(key: string) {
      attempts.delete(key)
    },
  }
}
