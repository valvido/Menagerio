// What casework.handle answers for one event. Who holds the conversation
// decides the shape: while the agent talks to the guest, its words go out as
// replies; once a colleague took over, they become drafts for that colleague.
import type { z } from 'zod'
import type { Actor } from './parse.ts'
import type { needsYouReason } from './values.ts'

/**
 * Why casework did not do what an event asked. Nothing changed.
 *   not_found    the case, job or draft does not exist, or is not this sender's
 *   not_allowed  this sender may not do this (not the holder, stay is over…)
 *   conflict     not possible as things stand (case resolved, draft already sent…)
 */
export type Refusal = { code: 'not_found' | 'not_allowed' | 'conflict'; reason: string }

export type CaseOutcome = {
  eventId: string
  /** The event was handled before. Nothing changed; this is the stored outcome. */
  repeated: boolean
  /** Sent to the guest. */
  replies: { reservationId: string; caseId?: string; text: string }[]
  /** Suggested to the colleague who took over; stored as open agent drafts. */
  drafts: { caseId: string; draftId: string; text: string }[]
  /** Cases and jobs this event changed, so screens know what to reload. */
  changed: { cases: string[]; jobs: string[] }
  /** Cases the agent handed to a person (Needs you), and why. */
  handedToPerson: { caseId: string; reason: z.infer<typeof needsYouReason> }[]
  /** Set when casework refused the event; then nothing else in the outcome changed. */
  refused?: Refusal
}

/**
 * What the sender of an event may see of its outcome. Drafts and handovers
 * are for colleagues: a guest gets only what was said to them, what changed
 * and whether the event was refused. A flat's owner gets no guest's words
 * either: only what changed and whether the event was refused.
 */
export function outcomeForSender(outcome: CaseOutcome, sender: Actor): CaseOutcome {
  if (sender.kind === 'guest') return { ...outcome, drafts: [], handedToPerson: [] }
  if (sender.kind === 'owner') return { ...outcome, replies: [], drafts: [], handedToPerson: [] }
  return outcome
}
