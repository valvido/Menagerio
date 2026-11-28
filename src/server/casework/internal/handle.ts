import { actorKey, type CaseEvent, type CaseOutcome } from '../../../domain/events/index.ts'
import type { Pg } from '../../postgres/index.ts'
import type { Ctx } from './context.ts'
import { draftDismissed, draftSent, guestSaid, staffHandedBack, staffResolved, staffSaid, staffTookOver, type Answer } from './conversation.ts'
import { outcomeFor, Refused, refusedOutcome } from './outcome.ts'
import type { Stamp } from './store.ts'

type Handler = (ctx: Ctx) => Promise<void>

/** The handler for each event type casework knows so far; null for the rest. */
function handlerFor(event: CaseEvent, answer: Answer): Handler | null {
  switch (event.type) {
    case 'guest.said':
      return (ctx) => guestSaid(ctx as Ctx<typeof event>, answer)
    case 'staff.said':
      return (ctx) => staffSaid(ctx as Ctx<typeof event>)
    case 'staff.tookOver':
      return (ctx) => staffTookOver(ctx as Ctx<typeof event>)
    case 'staff.handedBack':
      return (ctx) => staffHandedBack(ctx as Ctx<typeof event>)
    case 'draft.sent':
      return (ctx) => draftSent(ctx as Ctx<typeof event>)
    case 'draft.dismissed':
      return (ctx) => draftDismissed(ctx as Ctx<typeof event>)
    case 'staff.resolved':
      return (ctx) => staffResolved(ctx as Ctx<typeof event>)
    default:
      return null
  }
}

/**
 * Handles one event in one transaction. The event's id is recorded first
 * (handled_events, keyed by sender and id); a repeat gets the stored outcome
 * and changes nothing. A refusal rolls back what the handler wrote and is
 * stored as the outcome, so a retry is refused the same way.
 */
export async function handleEvent(
  pg: Pg,
  event: CaseEvent,
  deps: { answer: Answer; stamps: (at: string) => Stamp },
): Promise<CaseOutcome> {
  const { answer } = deps
  const handler = handlerFor(event, answer)
  if (!handler) return refusedOutcome(event.id, { code: 'conflict', reason: `${event.type} is not handled yet` })
  const actor = actorKey(event.actor)

  return pg.transaction(async (tx) => {
    const first = await tx`
      insert into handled_events (actor, id, type) values (${actor}, ${event.id}, ${event.type})
      on conflict (actor, id) do nothing returning id`
    if (first.length === 0) {
      const [row] = await tx<{ outcome: CaseOutcome | null }[]>`
        select outcome from handled_events where actor = ${actor} and id = ${event.id}`
      return { ...(row?.outcome ?? outcomeFor(event.id).build()), repeated: true }
    }

    const out = outcomeFor(event.id)
    let outcome: CaseOutcome
    try {
      await tx.savepoint((sp) => handler({ tx: sp, event, out, stamp: deps.stamps(event.at) }))
      outcome = out.build()
    } catch (error) {
      if (!(error instanceof Refused)) throw error
      outcome = refusedOutcome(event.id, error.refusal)
    }
    await tx`update handled_events set outcome = ${tx.json(outcome as never)} where actor = ${actor} and id = ${event.id}`
    return outcome
  })
}
