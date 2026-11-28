import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, send } from '../../api'
import type { JobChange } from '../../../domain/events'
import { useManagement } from './data'
import { rowVersion, stillWaiting, type SentChange } from './logic/jobs'
import { failureOf } from './logic/labels'

/** How long a screen waits for a change it sent to arrive through Realtime before it lets the person try again. */
const WAIT_FOR_ROW_MS = 8_000

export type JobChanger = {
  /** Sends one change to the job; answers true when casework made it. Ignored while busy. */
  change: (jobId: string, change: JobChange) => Promise<boolean>
  /** Sending, or the change went through and its job's live row has not caught up yet. */
  busy: boolean
  /** Why the last change did not go through, in words; null when it did. */
  error: string | null
}

/**
 * Changing jobs: every write is a job.changed event to casework; Realtime
 * brings the new rows. Stays busy until they arrive, so a second tap does not
 * send a second event for the same step.
 */
export function useJobChange(): JobChanger {
  const { jobs, members } = useManagement()
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState<SentChange | null>(null)
  const [error, setError] = useState<string | null>(null)

  const versionOf = useCallback((jobId: string) => rowVersion(jobs.find((j) => j.id === jobId), members), [jobs, members])
  const busy = sending || stillWaiting(sent, versionOf)
  const state = useRef({ busy, versionOf })
  useEffect(() => {
    state.current = { busy, versionOf }
  })

  // Realtime may miss the row: let the person try again after a while.
  useEffect(() => {
    if (!sent) return
    const timer = setTimeout(() => setSent(null), WAIT_FOR_ROW_MS)
    return () => clearTimeout(timer)
  }, [sent])

  const change = useCallback(async (jobId: string, jobChange: JobChange) => {
    if (state.current.busy) return false
    state.current.busy = true
    const version = state.current.versionOf(jobId)
    setSending(true)
    setError(null)
    try {
      const outcome = await send({ type: 'job.changed', jobId, change: jobChange })
      const failed = failureOf({ outcome })
      setError(failed)
      if (failed === null) setSent({ jobId, version })
      return failed === null
    } catch (e) {
      setError(failureOf({ error: e instanceof ApiError ? e : {} }))
      return false
    } finally {
      setSending(false)
    }
  }, [])
  return { change, busy, error }
}
