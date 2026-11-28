import { useCallback, useState } from 'react'
import { ApiError, send } from '../../api'
import type { JobChange } from '../../../domain/events'
import { failureOf } from './logic/labels'

export type JobChanger = {
  /** Sends one change to the job; answers true when casework made it. */
  change: (jobId: string, change: JobChange) => Promise<boolean>
  busy: boolean
  /** Why the last change did not go through, in words; null when it did. */
  error: string | null
}

/** Changing jobs: every write is a job.changed event to casework; Realtime brings the new rows. */
export function useJobChange(): JobChanger {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const change = useCallback(async (jobId: string, jobChange: JobChange) => {
    setBusy(true)
    setError(null)
    try {
      const outcome = await send({ type: 'job.changed', jobId, change: jobChange })
      const failed = failureOf({ outcome })
      setError(failed)
      return failed === null
    } catch (e) {
      setError(failureOf({ error: e instanceof ApiError ? e : {} }))
      return false
    } finally {
      setBusy(false)
    }
  }, [])
  return { change, busy, error }
}
