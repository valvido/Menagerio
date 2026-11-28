import type { CaseOutcome, Refusal } from '../../../domain/events/index.ts'

/** Thrown by a handler to refuse an event. Everything it wrote is rolled back. */
export class Refused extends Error {
  readonly refusal: Refusal
  constructor(code: Refusal['code'], reason: string) {
    super(reason)
    this.refusal = { code, reason }
  }
}

export const refuse = (code: Refusal['code'], reason: string): never => {
  throw new Refused(code, reason)
}

/** The outcome of one event, collected while handling it. */
export function outcomeFor(eventId: string) {
  const cases = new Set<string>()
  const jobs = new Set<string>()
  const result: Omit<CaseOutcome, 'changed'> = { eventId, repeated: false, replies: [], drafts: [], handedToPerson: [] }
  return {
    ...result,
    changedCase: (id: string) => void cases.add(id),
    changedJob: (id: string) => void jobs.add(id),
    build: (): CaseOutcome => ({ ...result, changed: { cases: [...cases], jobs: [...jobs] } }),
  }
}

export type OutcomeBuilder = ReturnType<typeof outcomeFor>

export const refusedOutcome = (eventId: string, refusal: Refusal): CaseOutcome => ({
  ...outcomeFor(eventId).build(),
  refused: refusal,
})
