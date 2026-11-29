// Sending events to the server: the only way a screen changes anything.
// Pure of React and Supabase; index.ts binds it to the signed-in session.
import type { CaseEvent, CaseOutcome } from '../../domain/events'
import type { GuestStay } from '../../domain/stay.ts'

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

/** An event as a screen sends it: the server adds the time and the sender (from the session). */
export type EventToSend = DistributiveOmit<CaseEvent, 'id' | 'at' | 'actor'>

/**
 * Why a send failed.
 * invalid: the server says the event is not well formed (a bug, not worth retrying).
 * forbidden: this sender may not send this event.
 * signed_out: no session, or the server no longer accepts it; sign in again.
 * unavailable: the server could not be reached or kept failing, after retries. Safe to send again with the same id.
 */
export type ApiErrorReason = 'invalid' | 'forbidden' | 'signed_out' | 'unavailable'

export class ApiError extends Error {
  readonly reason: ApiErrorReason
  readonly status: number | null
  readonly issues: string[]
  constructor(reason: ApiErrorReason, status: number | null, issues: string[] = []) {
    super(issues.length ? `${reason}: ${issues.join('; ')}` : reason)
    this.name = 'ApiError'
    this.reason = reason
    this.status = status
    this.issues = issues
  }
}

export type SendOptions = {
  /** The event id. Pass the same id to send an event again: the server handles it once. Default: a new UUID. */
  id?: string
}

export type ApiDeps = {
  fetch: (url: string, init: RequestInit) => Promise<Response>
  /** The signed-in session's access token, or null when signed out. */
  accessToken: () => Promise<string | null>
  newId: () => string
  /** Waits between retries. */
  wait: (ms: number) => Promise<void>
  /** Delays before each retry; its length is the number of retries. */
  retryDelaysMs?: readonly number[]
  /** How long one attempt may take before it is given up and retried (casework may call the model). */
  timeoutMs?: number
}

const DEFAULT_RETRY_DELAYS_MS = [300, 1000]
// A guest message can take the agent several model rounds (a workflow), each up to 30 s on the server:
// an attempt given up too early shows "Not sent" under a message the agent is still answering.
const DEFAULT_TIMEOUT_MS = 120_000

const reasonFor = (status: number): ApiErrorReason | 'retry' => {
  if (status === 400 || status === 422) return 'invalid'
  if (status === 401) return 'signed_out'
  if (status === 403) return 'forbidden'
  if (status === 408 || status === 429 || status >= 500) return 'retry'
  return 'invalid'
}

async function issuesOf(res: Response): Promise<string[]> {
  try {
    const body = (await res.json()) as { issues?: unknown; error?: unknown }
    if (Array.isArray(body.issues)) return body.issues.map(String)
    if (typeof body.error === 'string') return [body.error]
  } catch {
    // Not JSON: no details.
  }
  return []
}

/**
 * Builds `send`: posts one event to POST /api/events with the session's
 * bearer token and answers with casework's outcome. Network errors and server
 * errors, and attempts that take longer than the timeout, are retried with the
 * same event id, so the event is handled once.
 */
export function createApi(deps: ApiDeps) {
  const delays = deps.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS

  return async function send(event: EventToSend, options: SendOptions = {}): Promise<CaseOutcome> {
    const body = JSON.stringify({ ...event, id: options.id ?? deps.newId() })
    let lastStatus: number | null = null

    for (let attempt = 0; attempt <= delays.length; attempt++) {
      if (attempt > 0) await deps.wait(delays[attempt - 1])
      const token = await deps.accessToken()
      if (!token) throw new ApiError('signed_out', null)

      let res: Response
      try {
        res = await deps.fetch('/api/events', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
          body,
          // A stalled attempt is given up like a network error and retried with the same id.
          signal: AbortSignal.timeout(timeoutMs),
        })
      } catch {
        lastStatus = null
        continue
      }
      if (res.ok) return (await res.json()) as CaseOutcome
      const reason = reasonFor(res.status)
      lastStatus = res.status
      if (reason !== 'retry') throw new ApiError(reason, res.status, await issuesOf(res))
    }
    throw new ApiError('unavailable', lastStatus)
  }
}

export type Send = ReturnType<typeof createApi>

/**
 * Builds `getStay`: the signed-in guest's stay from GET /api/stay, a
 * guest-safe copy of Arbio's records (codes only while they are valid).
 */
export function createStayReader(deps: Pick<ApiDeps, 'fetch' | 'accessToken'>) {
  return async function getStay(): Promise<GuestStay> {
    const token = await deps.accessToken()
    if (!token) throw new ApiError('signed_out', null)
    let res: Response
    try {
      res = await deps.fetch('/api/stay', { headers: { authorization: `Bearer ${token}` } })
    } catch {
      throw new ApiError('unavailable', null)
    }
    if (res.ok) return (await res.json()) as GuestStay
    throw new ApiError(res.status === 401 ? 'signed_out' : 'unavailable', res.status, await issuesOf(res))
  }
}

/**
 * Builds `uploadPhoto`: posts one photo the guest attached (POST /api/photos)
 * and answers its path, for the `photos` of their next guest.said. Throws
 * ApiError: invalid when the server refuses the file (not an image, too large),
 * signed_out, or unavailable (safe to try again).
 */
export function createPhotoUploader(deps: Pick<ApiDeps, 'fetch' | 'accessToken'>) {
  return async function uploadPhoto(photo: Blob): Promise<string> {
    const token = await deps.accessToken()
    if (!token) throw new ApiError('signed_out', null)
    let res: Response
    try {
      res = await deps.fetch('/api/photos', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': photo.type || 'application/octet-stream' }, body: photo })
    } catch {
      throw new ApiError('unavailable', null)
    }
    if (res.ok) return ((await res.json()) as { path: string }).path
    const reason = res.status === 401 ? 'signed_out' : res.status === 403 ? 'forbidden' : res.status >= 500 ? 'unavailable' : 'invalid'
    throw new ApiError(reason, res.status, await issuesOf(res))
  }
}
