// Building management (package 22). The building's Hausverwaltung has no
// login: when a problem is the building's, the agent drafts an emergency email
// in German (its tool emailBuildingManagement), Property Management edits and
// sends it, and the building management answers on a form behind a one-time
// link. The answer is a partner.reported event on each case it concerns, so
// the agent tells the guests and the case shows "Building management answered".
//
// The email goes through the EmailSender seam: Resend when its key is set, the
// fake outbox otherwise (buildingEmailFromEnv).
import type { Casework } from '../casework/index.ts'
import type { Clock } from '../clock/index.ts'
import type { EmailSender } from '../dispatch/index.ts'
import type { Pg } from '../postgres/index.ts'
import { createService, type AnswerResult, type Colleague, type FormResult, type SendResult } from './internal/service.ts'

export { buildingTools } from './internal/draft.ts'
export { buildingEmailFromEnv, resendEmail } from './internal/email.ts'
export { expiresAt, hashToken, isWellFormed, newReplyToken, tokenState, type TokenRow } from './internal/token.ts'
export type { AnswerResult, Colleague, FormResult, ReplyForm, SendResult } from './internal/service.ts'

export type Building = {
  /**
   * Property Management sends the building's draft (with their edits to the
   * facts, or as drafted when `facts` is undefined). The reply link points at
   * `appUrl`. Answers the reply link only while the fake outbox is in use.
   */
  send(by: Colleague, emailId: string, facts: unknown, appUrl: string): Promise<SendResult>
  /** What the reply form shows for a token, or why the link does not work. */
  form(token: string): Promise<FormResult>
  /** The building management's answer: uses the token up and tells each case. */
  answer(token: string, body: unknown): Promise<AnswerResult>
}

export function createBuilding(deps: { pg: Pg; email: EmailSender; showReplyLink: boolean; casework: Casework; clock: Clock }): Building {
  return createService(deps)
}
