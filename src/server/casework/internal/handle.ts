import { actorKey, type CaseEvent, type CaseOutcome } from '../../../domain/events/index.ts'
import type { AgentModel } from '../../agent/index.ts'
import type { Pg } from '../../postgres/index.ts'
import { askAgent } from './agent.ts'
import type { Ctx } from './context.ts'
import { draftDismissed, draftSent, guestSaid, staffHandedBack, staffResolved, staffSaid, staffTookOver } from './conversation.ts'
import { jobChanged, jobOpened, type OnJobUpdate } from './jobs.ts'
import { outcomeFor, Refused } from './outcome.ts'
import { loadStay } from './stay.ts'
import { lockCase, type Stamp } from './store.ts'
import type { Tool } from './tools.ts'
import { deviceReported, partnerReported, timePassed } from './world.ts'

/** A job serving a case moved on: the agent tells that case's guest (or drafts it for the colleague). */
const tellCase: OnJobUpdate = async (ctx, caseId, update) => {
  const kase = await lockCase(ctx.tx, caseId)
  if (!kase) return
  await askAgent(ctx, { trigger: { kind: 'job_update', ...update }, stay: await loadStay(ctx.tx, kase.reservation_resource_id), kase })
}

function run(ctx: Ctx): Promise<void> {
  const event = ctx.event
  const as = <T extends CaseEvent>() => ctx as Ctx<T>
  switch (event.type) {
    case 'guest.said':
      return guestSaid(as<typeof event>())
    case 'staff.said':
      return staffSaid(as<typeof event>())
    case 'staff.tookOver':
      return staffTookOver(as<typeof event>())
    case 'staff.handedBack':
      return staffHandedBack(as<typeof event>())
    case 'draft.sent':
      return draftSent(as<typeof event>())
    case 'draft.dismissed':
      return draftDismissed(as<typeof event>())
    case 'staff.resolved':
      return staffResolved(as<typeof event>())
    case 'job.opened':
      return jobOpened(as<typeof event>())
    case 'job.changed':
      return jobChanged(as<typeof event>(), tellCase)
    case 'device.reported':
      return deviceReported(as<typeof event>())
    case 'partner.reported':
      return partnerReported(as<typeof event>())
    case 'time.passed':
      return timePassed(as<typeof event>())
  }
}

/**
 * Handles one event in one transaction. The event's id is recorded first
 * (handled_events, keyed by sender and id); a repeat gets the stored outcome
 * and changes nothing. A refusal rolls back what the handler wrote and is
 * stored as the outcome, so a retry is refused the same way.
 */
export async function handleEvent(pg: Pg, agent: { model: AgentModel; tools: Tool[]; stamps: (at: string) => Stamp }, event: CaseEvent): Promise<CaseOutcome> {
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
      await tx.savepoint((sp) => run({ tx: sp, event, out, stamp: agent.stamps(event.at), agent }))
      outcome = out.build()
    } catch (error) {
      if (!(error instanceof Refused)) throw error
      outcome = { ...outcomeFor(event.id).build(), refused: error.refusal }
    }
    await tx`update handled_events set outcome = ${tx.json(outcome as never)} where actor = ${actor} and id = ${event.id}`
    return outcome
  })
}
