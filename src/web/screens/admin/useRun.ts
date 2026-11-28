import { useState } from 'react'
import { ApiError, send, type EventToSend } from '../../api'

const ERRORS: Record<ApiError['reason'], string> = {
  forbidden: 'Only Guest Communication controls the agent.',
  signed_out: 'Your session has ended. Sign in again.',
  unavailable: 'The server could not be reached. Try again.',
  invalid: 'That did not go through.',
}

/**
 * Sends events from a screen one at a time: `busy` while one is on its way,
 * `error` when casework refused it (its reason) or the send failed.
 */
export function useRun() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function run(event: EventToSend): Promise<boolean> {
    setBusy(true)
    setError(null)
    try {
      const refused = (await send(event)).refused
      if (refused) setError(refused.reason)
      return !refused
    } catch (e) {
      setError(e instanceof ApiError ? ERRORS[e.reason] : 'Something went wrong. Try again.')
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}
