// casework.handle(event): every change to a case goes through here. Words
// follow GLOSSARY.md; the event and outcome types live in src/domain/events.
import { outcomeForSender, type CaseEvent, type CaseOutcome } from '../../domain/events/index.ts'
import type { Pg } from '../postgres/index.ts'
import { handleEvent } from './internal/handle.ts'
import { acknowledge } from './internal/scripted.ts'
import { createStamps } from './internal/store.ts'

export type Casework = {
  /**
   * Handles one event and answers what changed.
   *
   * - Idempotent per sender and event id: a repeat changes nothing and answers
   *   the stored outcome with `repeated: true`.
   * - Everything the event changes (messages, cases, events) commits in one
   *   transaction before it resolves; one guest's conversation is handled one
   *   event at a time.
   * - A refusal (`outcome.refused`) changes nothing.
   * - Guests only ever get guest-visible content.
   *
   * The event must come from parseEvent: its sender is trusted as is.
   * Throws only when the database fails.
   */
  handle(event: CaseEvent): Promise<CaseOutcome>
}

export function createCasework(deps: { pg: Pg }): Casework {
  const stamps = createStamps()
  return {
    handle: async (event) => outcomeForSender(await handleEvent(deps.pg, event, { answer: acknowledge, stamps }), event.actor),
  }
}
