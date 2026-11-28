// The dispatch worker: sends what is queued in notifications, one row at a
// time, with retries. Only the server writes notifications (no RLS policies).
//
// Each send is three steps, and no transaction is open while the outside
// service works:
//   1. claim: a short committed transaction counts the attempt (attempts + 1,
//      updated_at now), so the row is not due again until its retry wait is over;
//   2. send, with a timeout;
//   3. record: sent, or the error (failed after the last attempt).
// If the process dies, or recording fails, after a send, the row goes out
// again only after its retry wait, and at most MAX_ATTEMPTS times in all.
import type { Clock } from '../../clock/index.ts'
import type { Pg } from '../../postgres/index.ts'
import type { EmailSender, SmsSender } from '../index.ts'

export const MAX_ATTEMPTS = 5
export const SEND_TIMEOUT_MS = 10_000

/** How long to wait after the n-th attempt: 30 s, 1 min, 2 min, 4 min… */
export function retryDelayMs(attempts: number): number {
  return attempts <= 0 ? 0 : 30_000 * 2 ** (attempts - 1)
}

/** Whether a pending row is due for its next attempt at `now`. */
export function isDue(row: { attempts: number; updatedAt: Date }, now: Date): boolean {
  return row.attempts === 0 || row.updatedAt.getTime() + retryDelayMs(row.attempts) <= now.getTime()
}

type Row = { id: string; channel: 'sms' | 'email'; to_address: string; subject: string | null; body: string; attempts: number; updated_at: Date }

export type DispatchRun = { sent: number; retrying: number; failed: number }

export type WorkerDeps = {
  pg: Pg
  sms: SmsSender
  email: EmailSender
  /** Real time: retries wait in real seconds, also while a demo freezes the app's clock. */
  clock: Clock
  /** DEMO_SMS_TO: every SMS goes to this number instead (the data pack's numbers are fake). */
  demoSmsTo?: string | null
  /** How long one send may take (default SEND_TIMEOUT_MS). */
  sendTimeoutMs?: number
  /** Errors that are not the sender's, e.g. recording a result failed. */
  onError?: (error: unknown) => void
}

const describe = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 500)

const withTimeout = (promise: Promise<unknown>, ms: number) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`send timed out after ${ms / 1000} seconds`)), ms)
    promise.then(() => resolve(), reject).finally(() => clearTimeout(timer))
  })

/** Claims a due row: counts the attempt and commits. Null when it is not pending, not due, or another worker has it. */
async function claim(pg: Pg, id: string, now: Date): Promise<Row | null> {
  return pg.transaction(async (tx) => {
    const [row] = await tx<Row[]>`
      select id::text, channel, to_address, subject, body, attempts, updated_at
      from notifications where id = ${id} and status = 'pending' for update skip locked`
    if (!row || !isDue({ attempts: row.attempts, updatedAt: row.updated_at }, now)) return null
    await tx`update notifications set attempts = attempts + 1 where id = ${row.id}`
    return { ...row, attempts: row.attempts + 1 }
  })
}

/**
 * Sends every pending notification that is due, oldest first, up to `limit`.
 * Answers how many were sent, will be retried, or failed for good.
 */
export async function runOnce(deps: WorkerDeps, limit = 20): Promise<DispatchRun> {
  const run: DispatchRun = { sent: 0, retrying: 0, failed: 0 }
  const now = deps.clock.now()
  const candidates = await deps.pg.transaction(
    (tx) => tx<{ id: string; attempts: number; updated_at: Date }[]>`
      select id::text, attempts, updated_at from notifications where status = 'pending' order by created_at limit ${limit * 5}`,
  )
  const due = candidates.filter((r) => isDue({ attempts: r.attempts, updatedAt: r.updated_at }, now)).slice(0, limit)

  for (const { id } of due) {
    const row = await claim(deps.pg, id, now)
    if (!row) continue

    let error: unknown = null
    try {
      const send =
        row.channel === 'sms'
          ? deps.sms.send(
              deps.demoSmsTo && deps.demoSmsTo !== row.to_address
                ? { to: deps.demoSmsTo, text: `(for ${row.to_address}) ${row.body}` }
                : { to: row.to_address, text: row.body },
            )
          : deps.email.send({ to: row.to_address, subject: row.subject ?? 'Menagerio', body: row.body })
      await withTimeout(send, deps.sendTimeoutMs ?? SEND_TIMEOUT_MS)
    } catch (e) {
      error = e
    }

    try {
      if (!error) {
        await deps.pg.transaction((tx) => tx`update notifications set status = 'sent', sent_at = now(), last_error = null where id = ${row.id}`)
        run.sent++
        continue
      }
      const failed = row.attempts >= MAX_ATTEMPTS
      await deps.pg.transaction(
        (tx) => tx`update notifications set last_error = ${describe(error)}, status = ${failed ? 'failed' : 'pending'} where id = ${row.id}`,
      )
      if (failed) run.failed++
      else run.retrying++
    } catch (recordError) {
      // The attempt is already counted: the row waits for its retry instead of going out again at once.
      deps.onError?.(recordError)
    }
  }
  return run
}
