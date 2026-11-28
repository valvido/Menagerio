// Which timers have run out. Pure: what is open, and the time, in; the
// time.passed events to send out.

export type OpenJob = {
  id: string
  status: 'to_do' | 'in_progress' | 'waiting' | 'done' | 'cancelled'
  urgency: 'urgent' | 'high' | 'medium' | 'low'
  heldById: string | null
  dueAt: Date
  createdAt: Date
  /** The timers already sent for this job. */
  sent: { due: boolean; waitOver: boolean }
}

export type WaitingCase = {
  id: string
  /** Since when the case waits on the guest. */
  waitingSince: Date
  sentWaitOver: boolean
}

export type Timer = { jobId: string; reason: 'due' | 'wait_over'; key: string } | { caseId: string; reason: 'wait_over'; key: string }

/** An urgent or high job nobody took this long after it opened: the wait is over, someone must look. */
export const TAKE_WITHIN_MS = 15 * 60_000
/** A case waiting on the guest this long: the wait is over, the case needs another look. */
export const GUEST_WAIT_MS = 24 * 3_600_000

/**
 * The timers that ran out at `now`, each once: a job past its due time, an
 * urgent or high job not taken within 15 minutes, a case waiting on the guest
 * for a day. Each has a key that names it exactly, so sending it twice is one event.
 */
export function timersDue(input: { jobs: OpenJob[]; cases: WaitingCase[]; now: Date }): Timer[] {
  const { now } = input
  const timers: Timer[] = []
  for (const job of input.jobs) {
    if (job.status === 'done' || job.status === 'cancelled') continue
    if (!job.sent.due && job.dueAt <= now) timers.push({ jobId: job.id, reason: 'due', key: `${job.id}:due:${job.dueAt.getTime()}` })
    const notTaken = !job.heldById && (job.urgency === 'urgent' || job.urgency === 'high') && job.status === 'to_do'
    if (notTaken && !job.sent.waitOver && now.getTime() - job.createdAt.getTime() >= TAKE_WITHIN_MS) {
      timers.push({ jobId: job.id, reason: 'wait_over', key: `${job.id}:not_taken` })
    }
  }
  for (const kase of input.cases) {
    if (!kase.sentWaitOver && now.getTime() - kase.waitingSince.getTime() >= GUEST_WAIT_MS) {
      timers.push({ caseId: kase.id, reason: 'wait_over', key: `${kase.id}:guest_wait:${kase.waitingSince.getTime()}` })
    }
  }
  return timers
}
