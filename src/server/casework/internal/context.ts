import type { Actor, CaseEvent } from '../../../domain/events/index.ts'
import type { AgentModel } from '../../agent/index.ts'
import type { Tx } from '../../postgres/index.ts'
import type { OutcomeBuilder } from './outcome.ts'
import type { ActorRow, Stamp } from './store.ts'
import type { Tool } from './tools.ts'
import type { AgentWake } from './agent.ts'

/** Everything a handler needs for one event: its transaction, its outcome, its clock and the agent. */
export type Ctx<E extends CaseEvent = CaseEvent> = {
  tx: Tx
  event: E
  out: OutcomeBuilder
  /** The time for the next row this event writes. */
  stamp: Stamp
  agent: { model: AgentModel; tools: Tool[] }
  /** What the agent is asked to act on once the event's transaction has committed (wakeAgent). */
  wakes: AgentWake[]
}

export type EventOf<T extends CaseEvent['type']> = Extract<CaseEvent, { type: T }>

/** The sender as the actor columns of messages and events store it. */
export function actorRow(actor: Actor): ActorRow {
  switch (actor.kind) {
    case 'guest':
      return { kind: 'guest' }
    case 'colleague':
    case 'partner':
    case 'owner':
      return { kind: actor.kind, personId: actor.personId }
    case 'system':
      return { kind: 'system' }
  }
}

export const AGENT: ActorRow = { kind: 'agent' }
