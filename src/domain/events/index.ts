// The events every screen, timer and the world player send to casework.handle,
// and the outcome it answers with. The whole write interface of Menagerio.
import type { z } from 'zod'
import type { decisionOptionSchema, jobChangeSchema, jobDraftSchema, jobUpdateSchema, moneyRequestSchema, ownerAnswerSchema, preparedOfferSchema } from './events.ts'
import type { signInCheck } from './values.ts'

export { caseEventSchema, decisionOptionsSchema, jobUpdateSchema, moneyRequestSchema } from './events.ts'
export { actorKey, parseEvent } from './parse.ts'
export type { Actor, CaseEvent, EventType, ParsedEvent } from './parse.ts'
export { outcomeForSender, type CaseOutcome, type Refusal } from './outcome.ts'

export type DecisionOption = z.infer<typeof decisionOptionSchema>
export type JobDraft = z.infer<typeof jobDraftSchema>
export type JobChange = z.infer<typeof jobChangeSchema>
export type JobUpdate = z.infer<typeof jobUpdateSchema>
export type OwnerAnswer = z.infer<typeof ownerAnswerSchema>
export type SignInCheck = z.infer<typeof signInCheck>
export type PreparedOffer = z.infer<typeof preparedOfferSchema>
/** A refund or deposit claim handed to FinOps (money.requested, or casework's requestMoney). */
export type MoneyRequest = z.infer<typeof moneyRequestSchema>
