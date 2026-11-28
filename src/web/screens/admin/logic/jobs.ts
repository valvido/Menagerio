// Work by team: jobs grouped by the team they are handed to. Pure, no React.
// Words follow GLOSSARY.md: Job status, Handed to, Held by, Scope.
import type { Tables } from '../../../../domain/db.types'
import { isClosed } from '../../../../domain/jobs'

export type JobRow = Tables<'jobs'>
export type JobScope = JobRow['scope']

/** Overdue is not stored: a job past its due time that is not done or cancelled. */
export function isOverdue(job: Pick<JobRow, 'status' | 'due_at'>, now: Date): boolean {
  return !isClosed(job.status) && new Date(job.due_at) < now
}

/** Which jobs the board shows. */
export type BoardFilter = {
  scope: JobScope | 'all'
  /** open: everything not done or cancelled · overdue: only overdue · not_taken: open and held by nobody · all: done too */
  show: 'open' | 'overdue' | 'not_taken' | 'all'
}

export const DEFAULT_FILTER: BoardFilter = { scope: 'all', show: 'open' }

export type TeamColumn = {
  teamId: string
  /** The team's jobs that pass the filter: overdue first, then to do, in progress, waiting, done; earliest due first. */
  jobs: JobRow[]
  /** Counted over all the team's jobs, whatever the filter. */
  open: number
  overdue: number
  notTaken: number
}

const STATUS_ORDER: Record<JobRow['status'], number> = { to_do: 1, in_progress: 2, waiting: 3, done: 4, cancelled: 5 }

function rank(job: JobRow, now: Date) {
  return isOverdue(job, now) ? 0 : STATUS_ORDER[job.status]
}

function passes(job: JobRow, filter: BoardFilter, now: Date) {
  if (filter.scope !== 'all' && job.scope !== filter.scope) return false
  switch (filter.show) {
    case 'open':
      return !isClosed(job.status)
    case 'overdue':
      return isOverdue(job, now)
    case 'not_taken':
      return !isClosed(job.status) && job.held_by_id === null
    case 'all':
      return true
  }
}

/**
 * One column per team that has jobs, the team with the most open jobs first.
 * A team keeps its column when the filter hides all its jobs, so the board
 * does not jump around while filtering.
 */
export function workByTeam(jobs: readonly JobRow[], filter: BoardFilter, now: Date): TeamColumn[] {
  const teams = new Map<string, JobRow[]>()
  for (const job of jobs) teams.set(job.handed_to_id, [...(teams.get(job.handed_to_id) ?? []), job])

  return [...teams]
    .map(([teamId, all]) => {
      const open = all.filter((j) => !isClosed(j.status))
      return {
        teamId,
        jobs: all
          .filter((j) => passes(j, filter, now))
          .sort((a, b) => rank(a, now) - rank(b, now) || a.due_at.localeCompare(b.due_at) || a.id.localeCompare(b.id)),
        open: open.length,
        overdue: open.filter((j) => isOverdue(j, now)).length,
        notTaken: open.filter((j) => j.held_by_id === null).length,
      }
    })
    .sort((a, b) => b.open - a.open || a.teamId.localeCompare(b.teamId))
}

/** How many open jobs each scope has, for the filter chips. */
export function openByScope(jobs: readonly JobRow[]): Record<JobScope, number> {
  const counts: Record<JobScope, number> = { reservation: 0, unit: 0, multi_unit: 0 }
  for (const job of jobs) if (!isClosed(job.status)) counts[job.scope] += 1
  return counts
}
