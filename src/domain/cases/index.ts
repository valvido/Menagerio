// Where a case stands. Words follow GLOSSARY.md.
import { isClosed, type JobStatus } from '../jobs/index.ts'

export type CaseStatus = 'needs_you' | 'in_progress' | 'waiting_on_guest' | 'resolved'

/**
 * A case's status after a change:
 * - resolved stays resolved, and Needs you stays until a colleague takes over;
 * - resolved once every job is done (or cancelled) and the guest confirmed the fix
 *   (a case without jobs: once the guest confirmed);
 * - waiting on the guest when every job is done but the guest has not confirmed;
 * - in progress otherwise.
 * A colleague can still close a case without confirmation (staff.resolved, decision D3).
 */
export function caseStatus(input: { current: CaseStatus; jobs: JobStatus[]; guestConfirmed: boolean }): CaseStatus {
  if (input.current === 'resolved' || input.current === 'needs_you') return input.current
  const allDone = input.jobs.every(isClosed)
  if (allDone && input.guestConfirmed) return 'resolved'
  if (input.jobs.length > 0 && allDone) return 'waiting_on_guest'
  return 'in_progress'
}
