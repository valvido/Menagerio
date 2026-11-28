// What the world player asks the database before a row plays: whom a
// partner's call is about, and whether a row's "If …" holds.
import { berlinDate } from '../../../domain/time/index.ts'
import type { Pg } from '../../postgres/index.ts'
import type { Condition } from './script.ts'

export type Target = { caseId: string | null; jobId: string | null }

export type WorldFacts = {
  /** The guest's open case and the job serving it whose title matches `job` (a regex, case-insensitive). */
  target(reservationId: string, job?: string): Promise<Target>
  /** Whether `condition` holds for the reservation (and the job matching `job`) at `at`. */
  holds(condition: Condition, about: { reservationId: string; job?: string }, at: Date): Promise<boolean>
}

export function databaseFacts(pg: Pg): WorldFacts {
  const read = <T>(fn: Parameters<Pg['transaction']>[0]) => pg.transaction(fn) as Promise<T>

  async function target(reservationId: string, job?: string): Promise<Target> {
    return read<Target>(async (tx) => {
      const [kase] = await tx<{ id: string }[]>`
        select id from cases where reservation_resource_id = ${reservationId} and status <> 'resolved' order by updated_at desc limit 1`
      if (!kase || !job) return { caseId: kase?.id ?? null, jobId: null }
      const [row] = await tx<{ id: string }[]>`
        select j.id from case_jobs cj join jobs j on j.id = cj.job_id
        where cj.case_id = ${kase.id} and j.status not in ('done', 'cancelled') and j.title ~* ${job} order by j.created_at limit 1`
      return { caseId: kase.id, jobId: row?.id ?? null }
    })
  }

  return {
    target,
    async holds(condition, about, at) {
      switch (condition) {
        case 'job_open':
        case 'job_booked_that_day':
        case 'owner_asked': {
          const { jobId } = await target(about.reservationId, about.job)
          if (!jobId) return false
          if (condition === 'job_open') return true
          const [job] = await read<{ booked_for: Date | null; owner_consent: string | null }[]>(
            (tx) => tx`select booked_for, owner_consent from jobs where id = ${jobId}`,
          )
          return condition === 'owner_asked' ? job.owner_consent !== null : job.booked_for !== null && berlinDate(job.booked_for) === berlinDate(at)
        }
        case 'call_live': {
          const rows = await read<unknown[]>((tx) => tx`select 1 from calls where reservation_resource_id = ${about.reservationId} and status = 'live'`)
          return rows.length > 0
        }
        case 'backup_key_given':
        case 'guest_got_in':
        case 'guest_still_stuck': {
          const rows = await read<{ kind: string; result: string | null }[]>(
            (tx) => tx`
              select e.kind, e.data ->> 'result' as result from events e join cases c on c.id = e.case_id
              where c.reservation_resource_id = ${about.reservationId} and e.kind in ('door_unlock', 'backup_key_given') and e.visibility = 'internal'`,
          )
          const keyGiven = rows.some((r) => r.kind === 'backup_key_given')
          const opened = rows.some((r) => r.kind === 'door_unlock' && r.result === 'opened')
          if (condition === 'backup_key_given') return keyGiven
          return condition === 'guest_got_in' ? keyGiven || opened : !keyGiven && !opened
        }
      }
    },
  }
}
