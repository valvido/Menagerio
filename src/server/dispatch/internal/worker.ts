// The dispatch worker: sends what is queued in notifications, one row at a
// time, with retries. Only the server writes notifications (no RLS policies).
import type { Clock } from '../../clock/index.ts'
import type { Pg } from '../../postgres/index.ts'
import type { EmailSender, SmsSender } from '../index.ts'

export const MAX_ATTEMPTS = 5

/** How long to wait after the n-th failed attempt: 30 s, 1 min, 2 min, 4 min… */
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
}

const describe = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 500)

/**
 * Sends every pending notification that is due, oldest first, up to `limit`.
 * Each row is locked while it is sent (skip locked), so two workers never send
 * the same one. A failure counts an attempt and keeps the error; after
 * MAX_ATTEMPTS the row is failed and left alone.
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
    await deps.pg.transaction(async (tx) => {
      const [row] = await tx<Row[]>`
        select id::text, channel, to_address, subject, body, attempts, updated_at
        from notifications where id = ${id} and status = 'pending' for update skip locked`
      if (!row || !isDue({ attempts: row.attempts, updatedAt: row.updated_at }, now)) return
      try {
        if (row.channel === 'sms') {
          const redirected = deps.demoSmsTo && deps.demoSmsTo !== row.to_address
          await deps.sms.send({ to: redirected ? deps.demoSmsTo! : row.to_address, text: redirected ? `[for ${row.to_address}] ${row.body}` : row.body })
        } else {
          await deps.email.send({ to: row.to_address, subject: row.subject ?? 'Menagerio', body: row.body })
        }
        await tx`update notifications set status = 'sent', sent_at = now(), attempts = attempts + 1, last_error = null where id = ${row.id}`
        run.sent++
      } catch (error) {
        const failed = row.attempts + 1 >= MAX_ATTEMPTS
        await tx`
          update notifications set attempts = attempts + 1, last_error = ${describe(error)}, status = ${failed ? 'failed' : 'pending'}
          where id = ${row.id}`
        if (failed) run.failed++
        else run.retrying++
      }
    })
  }
  return run
}
