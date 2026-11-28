// What casework.handle answers for one event. Who holds the conversation
// decides the shape: while the agent talks to the guest, its words go out as
// replies; once a colleague took over, they become drafts for that colleague.
import type { z } from 'zod'
import type { needsYouReason } from './values.ts'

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
}
