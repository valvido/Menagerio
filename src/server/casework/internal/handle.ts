import { actorKey, type CaseEvent, type CaseOutcome } from '../../../domain/events/index.ts'
import type { AgentModel } from '../../agent/index.ts'
import { retryOnDeadlock, type Pg } from '../../postgres/index.ts'
import { apply, fetchFor, prepare, wakeAgent, type AgentDecision, type AgentWake } from './agent.ts'
import type { Ctx } from './context.ts'
import { draftDismissed, draftSent, guestSaid, staffHandedBack, staffResolved, staffSaid, staffTookOver } from './conversation.ts'
import { jobChanged, jobOpened, type OnJobUpdate } from './jobs.ts'
import { outcomeFor, Refused } from './outcome.ts'
import type { Stamp } from './store.ts'
import type { Tool } from './tools.ts'
import { deviceReported, partnerReported, timePassed } from './world.ts'

type Agent = { model: AgentModel; tools: Tool[]; stamps: (at: string) => Stamp }

/** The outcome as handled_events stores it: with the agent's wakes until it has acted on them. */
type Stored = CaseOutcome & { agentPending?: AgentWake[] }

/** A job serving a case moved on: the agent tells that case's guest (or drafts it for the colleague). */
const tellCase: OnJobUpdate = async (ctx, caseId, update) => {
  const [kase] = await ctx.tx<{ reservation_resource_id: string }[]>`select reservation_resource_id from cases where id = ${caseId}`
  if (!kase) return
  wakeAgent(ctx, { trigger: { kind: 'job_update', ...update }, reservationId: kase.reservation_resource_id, caseId })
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

const unique = (ids: string[]) => [...new Set(ids)]

/** The event's outcome and what the agent did after it, as one outcome. */
function merged(first: CaseOutcome, then: CaseOutcome): CaseOutcome {
  return {
    ...first,
    replies: [...first.replies, ...then.replies],
    drafts: [...first.drafts, ...then.drafts],
    changed: { cases: unique([...first.changed.cases, ...then.changed.cases]), jobs: unique([...first.changed.jobs, ...then.changed.jobs]) },
    handedToPerson: [...first.handedToPerson, ...then.handedToPerson],
  }
}

const withoutPending = ({ agentPending, ...outcome }: Stored): CaseOutcome => {
  void agentPending
  return outcome
}

/**
 * Handles one event: what it changes commits in one transaction, then the
 * agent acts on it. The event's id is recorded first (handled_events, keyed by
 * sender and id); a repeat gets the stored outcome and changes nothing. A
 * refusal rolls back what the handler wrote and is stored as the outcome, so a
 * retry is refused the same way.
 *
 * The model runs with no transaction open. Its wakes are stored with the event
 * until the agent's calls are applied, in a second transaction that checks
 * they are still pending: two copies of an event never both apply, and a
 * retry after a failure in between finishes what the first attempt started.
 */
export async function handleEvent(pg: Pg, agent: Agent, event: CaseEvent): Promise<CaseOutcome> {
  const actor = actorKey(event.actor)

  // Each transaction may run again if Postgres ends it to break a deadlock: the stored outcome makes that safe.
  const recorded = await retryOnDeadlock(() => pg.transaction(async (tx): Promise<{ stored: Stored; repeated: boolean }> => {
    const first = await tx`
      insert into handled_events (actor, id, type) values (${actor}, ${event.id}, ${event.type})
      on conflict (actor, id) do nothing returning id`
    if (first.length === 0) {
      const [row] = await tx<{ outcome: Stored | null }[]>`select outcome from handled_events where actor = ${actor} and id = ${event.id}`
      return { stored: row?.outcome ?? outcomeFor(event.id).build(), repeated: true }
    }

    const out = outcomeFor(event.id)
    const wakes: AgentWake[] = []
    let stored: Stored
    try {
      await tx.savepoint((sp) => run({ tx: sp, event, out, stamp: agent.stamps(event.at), agent, wakes }))
      stored = wakes.length ? { ...out.build(), agentPending: wakes } : out.build()
    } catch (error) {
      if (!(error instanceof Refused)) throw error
      stored = { ...outcomeFor(event.id).build(), refused: error.refusal }
    }
    await tx`update handled_events set outcome = ${tx.json(stored as never)} where actor = ${actor} and id = ${event.id}`
    return { stored, repeated: false }
  }))

  const pending = recorded.stored.agentPending ?? []
  if (!pending.length) return { ...withoutPending(recorded.stored), repeated: recorded.repeated }

  // The model decides with no transaction open: nothing is locked while it thinks.
  const decisions: AgentDecision[] = []
  for (const wake of pending) {
    const prepared = await pg.transaction((tx) => prepare(tx, wake, new Date(event.at)))
    if (!prepared) continue
    const calls = await agent.model.decide(prepared.context, agent.tools)
    // Tools that reach outside (a web search) do so here, still with nothing locked.
    decisions.push({ wake, calls, partnerIds: prepared.partnerIds, fetched: await fetchFor(agent.tools, calls, prepared.context) })
  }

  return retryOnDeadlock(() => pg.transaction(async (tx) => {
    const [row] = await tx<{ outcome: Stored }[]>`
      select outcome from handled_events where actor = ${actor} and id = ${event.id} for update`
    // Another copy of this event applied the agent's calls first.
    if (!row.outcome.agentPending?.length) return { ...withoutPending(row.outcome), repeated: true }
    const out = outcomeFor(event.id)
    const ctx: Ctx = { tx, event, out, stamp: agent.stamps(event.at), agent, wakes: [] }
    for (const decision of decisions) await tx.savepoint((sp) => apply({ ...ctx, tx: sp }, decision))
    const outcome = merged(withoutPending(row.outcome), out.build())
    await tx`update handled_events set outcome = ${tx.json(outcome as never)} where actor = ${actor} and id = ${event.id}`
    return { ...outcome, repeated: recorded.repeated }
  }))
}
