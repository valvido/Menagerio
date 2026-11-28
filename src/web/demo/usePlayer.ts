import { useEffect, useState } from 'react'
import { stateAt, stepDuration, type DemoScenario } from './script'

/** Waits this long before the first step, so the screens are seen empty first. */
const FIRST_STEP_MS = 900

/**
 * Plays a scenario step by step on a timer, with pause, back and next. What
 * the screens show is worked out from the steps played (stateAt), so the
 * controls only move a counter.
 */
export function usePlayer(scenario: DemoScenario) {
  const [played, setPlayed] = useState(0)
  const [playing, setPlaying] = useState(true)
  const total = scenario.steps.length
  const done = played >= total

  useEffect(() => {
    if (!playing || done) return
    const wait = played === 0 ? FIRST_STEP_MS : stepDuration(scenario.steps[played - 1])
    const timer = setTimeout(() => setPlayed((n) => Math.min(n + 1, total)), wait)
    return () => clearTimeout(timer)
  }, [playing, done, played, scenario, total])

  return {
    state: stateAt(scenario, played),
    played,
    total,
    done,
    playing: playing && !done,
    toggle: () => (done ? (setPlayed(0), setPlaying(true)) : setPlaying(!playing)),
    next: () => setPlayed((n) => Math.min(n + 1, total)),
    back: () => {
      setPlaying(false)
      setPlayed((n) => Math.max(n - 1, 0))
    },
    restart: () => {
      setPlayed(0)
      setPlaying(true)
    },
  }
}
