// Which timers have run out. Pure: what is open, and the time, in; the
// time.passed events to send out.
import { holdTimer } from '../../../domain/parking/index.ts'

export type OpenJob = {
  id: string
  status: 'to_do' | 'in_progress' | 'waiting' | 'done' | 'cancelled'
  urgency: 'urgent' | 'high' | 'medium' | 'low'
  heldById: string | null
  dueAt: Date
  /** When the team that has it now got it: when it opened, or its last hand-over to another team. */
  handedAt: Date
  /** The timers already sent for this job: past this due time, and "not taken" since handedAt. */
  sent: { due: boolean; waitOver: boolean }
}

export type WaitingCase = {
  id: string
  /** Since when the case waits on the guest. */
  waitingSince: Date
  sentWaitOver: boolean
}

/** A running workflow run: when its step's wait ends, and when it must go to a person (its limit). */
export type RunningRun = {
  id: string
  caseId: string
  stepId: string | null
  waitingUntil: Date | null
  handOverAt: Date
  /** Parked on a step the model works (no waitingUntil): when that step counts as given up. */
  givenUpAt?: Date | null
}

/** An offer the guest has not answered yet (src/domain/moves). */
export type OpenOffer = { id: string; caseId: string; answerBy: Date }

/** A garage space held for a payment (src/domain/parking): when the guest is reminded, and when it is released. */
export type WaitingHold = { id: string; caseId: string; remindAt: Date; expiresAt: Date; reminded: boolean }

export type Timer = { jobId: string; reason: 'due' | 'wait_over'; key: string } | { caseId: string; reason: 'wait_over'; key: string }

/** An urgent or high job nobody took this long after it opened: the wait is over, someone must look. */
export const TAKE_WITHIN_MS = 15 * 60_000
/** A case waiting on the guest this long: the wait is over, the case needs another look. */
export const GUEST_WAIT_MS = 24 * 3_600_000

/**
 * The timers that ran out at `now`, each once: a job past its due time, an
 * urgent or high job not taken within 15 minutes of reaching its team, a case waiting on the guest
 * for a day, an offer the guest did not answer by its time, a garage space
 * held for a payment that needs its reminder or its release. Each has a key that names it exactly, so sending it twice is one event.
 */
export function timersDue(input: { jobs: OpenJob[]; cases: WaitingCase[]; runs?: RunningRun[]; offers?: OpenOffer[]; holds?: WaitingHold[]; now: Date }): Timer[] {
  const { now } = input
  const timers: Timer[] = []
  for (const job of input.jobs) {
    if (job.status === 'done' || job.status === 'cancelled') continue
    if (!job.sent.due && job.dueAt <= now) timers.push({ jobId: job.id, reason: 'due', key: `${job.id}:due:${job.dueAt.getTime()}` })
    const notTaken = !job.heldById && (job.urgency === 'urgent' || job.urgency === 'high') && job.status === 'to_do'
    if (notTaken && !job.sent.waitOver && now.getTime() - job.handedAt.getTime() >= TAKE_WITHIN_MS) {
      timers.push({ jobId: job.id, reason: 'wait_over', key: `${job.id}:not_taken:${job.handedAt.getTime()}` })
    }
  }
  for (const kase of input.cases) {
    if (!kase.sentWaitOver && now.getTime() - kase.waitingSince.getTime() >= GUEST_WAIT_MS) {
      timers.push({ caseId: kase.id, reason: 'wait_over', key: `${kase.id}:guest_wait:${kase.waitingSince.getTime()}` })
    }
  }
  // A workflow run past its hand-over limit, or whose wait ran out: once per run, and once per step's wait.
  for (const run of input.runs ?? []) {
    if (run.handOverAt <= now) timers.push({ caseId: run.caseId, reason: 'wait_over', key: `run:${run.id}:limit` })
    else if (run.waitingUntil && run.waitingUntil <= now) {
      timers.push({ caseId: run.caseId, reason: 'wait_over', key: `run:${run.id}:${run.stepId}:${run.waitingUntil.getTime()}` })
    } else if (!run.waitingUntil && run.stepId && run.givenUpAt && run.givenUpAt <= now) {
      // The model's decision for the step never came back: the step timed out.
      timers.push({ caseId: run.caseId, reason: 'wait_over', key: `run:${run.id}:${run.stepId}:given_up:${run.givenUpAt.getTime()}` })
    }
  }
  // An offer not answered in time runs out: no answer is not a yes. Once per offer.
  for (const offer of input.offers ?? []) {
    if (offer.answerBy <= now) timers.push({ caseId: offer.caseId, reason: 'wait_over', key: `offer:${offer.id}` })
  }
  // A garage space held for a payment: the reminder once, then the release (never a reminder after it ran out).
  for (const hold of input.holds ?? []) {
    const due = holdTimer(hold, now)
    if (due) timers.push({ caseId: hold.caseId, reason: 'wait_over', key: `parking:${hold.id}:${due}` })
  }
  return timers
}
