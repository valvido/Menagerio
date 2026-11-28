import { useEffect, useMemo, useState } from 'react'
import { readClock, serverTime, type ClockSample } from './clock.ts'

/**
 * The server's time, for due times and overdue jobs: read from GET /api/clock
 * every `readEveryMs`, and moving on
 * every `tickMs` in between.
 */
export function useServerNow({ tickMs = 30_000, readEveryMs = 15_000 } = {}): Date {
  const [sample, setSample] = useState<ClockSample | null>(null)
  const [browserNow, setBrowserNow] = useState(() => Date.now())

  useEffect(() => {
    let live = true
    const read = async () => {
      const next = await readClock((url) => fetch(url), () => Date.now())
      if (live && next) {
        setSample(next)
        setBrowserNow(Date.now())
      }
    }
    void read()
    const reader = setInterval(() => void read(), readEveryMs)
    return () => {
      live = false
      clearInterval(reader)
    }
  }, [readEveryMs])

  useEffect(() => {
    const ticker = setInterval(() => setBrowserNow(Date.now()), tickMs)
    return () => clearInterval(ticker)
  }, [tickMs])

  return useMemo(() => serverTime(sample, browserNow), [sample, browserNow])
}
