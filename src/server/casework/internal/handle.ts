import { randomUUID } from 'node:crypto'
import { actorKey, type CaseEvent, type CaseOutcome } from '../../../domain/events/index.ts'
import type { AgentModel } from '../../agent/index.ts'
import { retryOnDeadlock, type Pg } from '../../postgres/index.ts'
import { offeredTools, whyOff } from '../../../domain/agents/index.ts'
import { citationsFromKnowledge } from '../../../domain/playbook/index.ts'
import { apply, fetchFor, prepare, wakeAgent, wakingOf, type AgentDecision, type AgentWake } from './agent.ts'
import { loadControls } from './control.ts'
import { planStep, runWaitingFor, type WorkflowChoice } from './runtime.ts'
import type { Ctx } from './context.ts'
import { draftDismissed, draftSent, guestSaid, staffHandedBack, staffResolved, staffSaid, staffTookOver } from './conversation.ts'
import { helpRequested } from './help.ts'
import { jobChanged, jobOpened, ownerAnswered, type OnJobUpdate } from './jobs.ts'
import { compensationAsked, compensationDecided } from './compensation.ts'
import { moneyDone, moneyRequested } from './money.ts'
import { guestAnswered } from './moves.ts'
import { moveHeld } from './relocate.ts'
import { outcomeFor, Refused } from './outcome.ts'
import { actionApproved, actionUndone, agentLevelSet, agentPaused, agentResumed, agentStoppedAll, agentSwitched, agentTold, toolSet } from './supervision.ts'
import type { Stamp } from './store.ts'
import type { Tool } from './tools.ts'
import { deviceReported, partnerReported, timePassed } from './world.ts'

type Agent = { model: AgentModel; tools: Tool[]; stamps: (at: string) => Stamp; workflows?: WorkflowChoice }

/** Who works the agent's pending wakes of an event right now, and until when that claim holds without a sign of life. */
type Lease = { by: string; until: number }

/** The outcome as handled_events stores it: with the agent's wakes, round and lease until finished. */
type Stored = CaseOutcome & { agentPending?: AgentWake[]; agentRound?: number; agentLease?: Lease }

/**
 * How copies of one event wait for each other. A lease is renewed with every round, so it must
 * outlast one round: the model's decisions for the pending wakes. Real time, not the server's
 * clock, which may stand still in a demo.
 */
export type HandleTiming = { leaseMs: number; pollMs: number; now: () => number; wait: (ms: number) => Promise<void> }

const TIMING: HandleTiming = {
  leaseMs: 60_000,
  pollMs: 500,
  now: () => Date.now(),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}

/**
 * A job serving a case moved on: the agent tells that case's guest (or drafts
 * it for the colleague). A workflow run waiting for the case's work to be done
 * moves on instead, once every job is.
 */
const tellCase: OnJobUpdate = async (ctx, caseId, update) => {
  const [kase] = await ctx.tx<{ reservation_resource_id: string | null }[]>`select reservation_resource_id from cases where id = ${caseId}`
  if (!kase) return
  const waiting = update.allJobsDone ? await runWaitingFor(ctx.tx, caseId, 'job.changed') : null
  wakeAgent(ctx, { trigger: { kind: 'job_update', ...update }, reservationId: kase.reservation_resource_id, caseId, ...(waiting ? { run: waiting.wake } : {}) })
}

/** A decision can take this many model rounds: a workflow may go through several steps the model works, one after another. */
const MAX_ROUNDS = 8

const timeout = (ms: number) => new Promise<'timed_out'>((resolve) => setTimeout(() => resolve('timed_out'), ms).unref?.())

/**
 * The model's decision for one wake, with no transaction open. A workflow
 * step gets only its tools, at its level, within its time budget; a resume
 * needs no model at all. Agent control first: while the agent is paused on
 * the case or switched off, no model is called (apply hands the case to a
 * person), and a tool switched off is never offered.
 */
async function decide(pg: Pg, agent: Agent, wake: AgentWake, at: Date): Promise<AgentDecision | null> {
  const prepared = await pg.transaction(async (tx) => {
    const p = await prepare(tx, wake, at, agent.workflows)
    return p && { ...p, controls: await loadControls(tx, p.context.case?.id ?? null) }
  })
  if (!prepared) return null
  const { controls } = prepared
  const off = whyOff(controls, wakingOf(wake))
  // With the workflow runner off, a guest's message a run waited for goes to the agent as usual.
  if (off && wake.run?.do === 'check' && whyOff(controls, wakingOf({ ...wake, run: undefined })) === null) return decide(pg, agent, { ...wake, run: undefined }, at)
  if (off) return { wake, calls: [], partnerIds: prepared.partnerIds, off }
  const allowed = offeredTools(agent.tools, controls)
  if (wake.run?.do === 'resume') return { wake, calls: [], partnerIds: prepared.partnerIds }
  const citations = citationsFromKnowledge(prepared.context.knowledge)
  const cited = citations.length ? { citations, knowledgeTopic: prepared.context.knowledge?.topic ?? null } : {}
  if (wake.run) {
    const plan = await pg.transaction((tx) => planStep(tx, wake, allowed))
    // The run moved on meanwhile: a guest message it was to check goes to the agent as usual.
    if (!plan) return wake.run.do === 'check' ? decide(pg, agent, { ...wake, run: undefined }, at) : null
    const context = { ...prepared.context, step: plan.step }
    const answer = await Promise.race([agent.model.decide(context, plan.tools, { level: plan.level, timeoutMs: plan.timeoutMs }), timeout(plan.timeoutMs)])
    if (answer === 'timed_out') return { wake, calls: [], partnerIds: prepared.partnerIds, tools: plan.tools, timedOut: true }
    return { wake, calls: answer, partnerIds: prepared.partnerIds, tools: plan.tools, fetched: await fetchFor(plan.tools, answer, context), ...cited }
  }
  // followWorkflow is offered only when there is a workflow to follow.
  const tools = prepared.context.workflows?.length ? allowed : allowed.filter((t) => t.name !== 'followWorkflow')
  // The level a colleague set for this case; without one the model's default.
  const level = controls.case?.level
  const calls = level ? await agent.model.decide(prepared.context, tools, { level }) : await agent.model.decide(prepared.context, tools)
  // Tools that reach outside (a web search) do so here, still with nothing locked.
  return { wake, calls, partnerIds: prepared.partnerIds, tools, fetched: await fetchFor(tools, calls, prepared.context), ...cited }
}

function run(ctx: Ctx): Promise<void> {
  const event = ctx.event
  const as = <T extends CaseEvent>() => ctx as Ctx<T>
  switch (event.type) {
    case 'guest.said':
      return guestSaid(as<typeof event>())
    case 'guest.answered':
      return guestAnswered(as<typeof event>())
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
    case 'owner.answered':
      return ownerAnswered(as<typeof event>(), tellCase)
    case 'move.held':
      return moveHeld(as<typeof event>(), tellCase)
    case 'money.requested':
      return moneyRequested(as<typeof event>())
    case 'money.done':
      return moneyDone(as<typeof event>())
    case 'compensation.asked':
      return compensationAsked(as<typeof event>())
    case 'compensation.decided':
      return compensationDecided(as<typeof event>())
    case 'device.reported':
      return deviceReported(as<typeof event>())
    case 'partner.reported':
      return partnerReported(as<typeof event>())
    case 'time.passed':
      return timePassed(as<typeof event>())
    case 'help.requested':
      return helpRequested(as<typeof event>())
    case 'agent.paused':
      return agentPaused(as<typeof event>())
    case 'agent.resumed':
      return agentResumed(as<typeof event>())
    case 'agent.stoppedAll':
      return agentStoppedAll(as<typeof event>())
    case 'agent.told':
      return agentTold(as<typeof event>())
    case 'agent.levelSet':
      return agentLevelSet(as<typeof event>())
    case 'agent.switched':
      return agentSwitched(as<typeof event>())
    case 'tool.set':
      return toolSet(as<typeof event>())
    case 'action.approved':
      return actionApproved(as<typeof event>())
    case 'action.undone':
      return actionUndone(as<typeof event>())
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

const withoutPending = ({ agentPending, agentRound, agentLease, ...outcome }: Stored): CaseOutcome => {
  void agentPending
  void agentRound
  void agentLease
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
 *
 * Whoever works the wakes holds a lease on them, renewed every round. A copy
 * of the event that finds a live lease (the sender's retry reached another
 * server) waits for that answer instead of asking the model again, and takes
 * the work over only once the lease ran out (that server died). A guest's
 * message also waits for the agent to finish their earlier one, so two
 * messages sent close together are not both answered from the same view.
 */
export async function handleEvent(pg: Pg, agent: Agent, event: CaseEvent, timing: Partial<HandleTiming> = {}): Promise<CaseOutcome> {
  const actor = actorKey(event.actor)
  const { leaseMs, pollMs, now, wait } = { ...TIMING, ...timing }
  const me = randomUUID()
  const lease = (): Lease => ({ by: me, until: now() + leaseMs })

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
      stored = wakes.length ? { ...out.build(), agentPending: wakes, agentRound: 0, agentLease: lease() } : out.build()
    } catch (error) {
      if (!(error instanceof Refused)) throw error
      stored = { ...outcomeFor(event.id).build(), refused: error.refusal }
    }
    await tx`update handled_events set outcome = ${tx.json(stored as never)} where actor = ${actor} and id = ${event.id}`
    return { stored, repeated: false }
  }))

  if (!recorded.stored.agentPending?.length) return { ...withoutPending(recorded.stored), repeated: recorded.repeated }

  // A copy: while someone else works the wakes, wait for their answer; take over only when their lease ran out.
  let mine = recorded.stored
  while (recorded.repeated) {
    const found = await retryOnDeadlock(() => pg.transaction(async (tx): Promise<{ done: Stored } | { taken: Stored } | null> => {
      const [row] = await tx<{ outcome: Stored }[]>`
        select outcome from handled_events where actor = ${actor} and id = ${event.id} for update`
      if (!row.outcome.agentPending?.length) return { done: row.outcome }
      if (row.outcome.agentLease && row.outcome.agentLease.until > now()) return null
      const taken: Stored = { ...row.outcome, agentLease: lease() }
      await tx`update handled_events set outcome = ${tx.json(taken as never)} where actor = ${actor} and id = ${event.id}`
      return { taken }
    }))
    if (found && 'done' in found) return { ...withoutPending(found.done), repeated: true }
    if (found) {
      mine = found.taken
      break
    }
    await wait(pollMs)
  }

  // A guest who sends two messages close together gets them answered one after the other: the second
  // waits until the agent is done with the first, so it knows that answer and does not give it again.
  // Bounded by the first one's lease.
  while (event.type === 'guest.said') {
    const earlier = await pg.transaction((tx) => tx`
      select 1 from handled_events earlier, handled_events this
      where this.actor = ${actor} and this.id = ${event.id}
        and earlier.actor = this.actor and earlier.type = 'guest.said' and (earlier.handled_at, earlier.id) < (this.handled_at, this.id)
        and jsonb_array_length(coalesce(earlier.outcome -> 'agentPending', '[]'::jsonb)) > 0
        and (earlier.outcome -> 'agentLease' ->> 'until')::numeric > ${now()}
      limit 1`)
    if (!earlier.length) break
    await wait(pollMs)
  }

  let pending = mine.agentPending ?? []
  let expectedRound = mine.agentRound ?? 0

  // The model decides with no transaction open: nothing is locked while it thinks. A decision may
  // ask for the model again (a workflow reached a step the model works): up to MAX_ROUNDS rounds.
  // Each round persists any follow-up wakes and its round counter so a retry after a failure
  // between rounds resumes cleanly without stranding the workflow or applying twice.
  let outcome: CaseOutcome = withoutPending(mine)
  try {
    while (pending.length && expectedRound < MAX_ROUNDS) {
      const decisions: AgentDecision[] = []
      for (const wake of pending) {
        const decision = await decide(pg, agent, wake, new Date(event.at))
        if (decision) decisions.push(decision)
      }
      const round = expectedRound
      const result = await retryOnDeadlock(() => pg.transaction(async (tx) => {
        const [row] = await tx<{ outcome: Stored }[]>`
          select outcome from handled_events where actor = ${actor} and id = ${event.id} for update`
        // Another copy of this event already applied this round or finished every pending wake.
        if (!row.outcome.agentPending?.length || (row.outcome.agentRound ?? 0) !== round) {
          return { outcome: withoutPending(row.outcome), next: [], repeated: true }
        }
        const out = outcomeFor(event.id)
        const ctx: Ctx = { tx, event, out, stamp: agent.stamps(event.at), agent, wakes: [] }
        for (const decision of decisions) await tx.savepoint((sp) => apply({ ...ctx, tx: sp }, decision))
        const after = merged(withoutPending(row.outcome), out.build())
        const nextWakes = round + 1 < MAX_ROUNDS ? ctx.wakes : []
        const nextStored: Stored = nextWakes.length ? { ...after, agentPending: nextWakes, agentRound: round + 1, agentLease: lease() } : after
        await tx`update handled_events set outcome = ${tx.json(nextStored as never)} where actor = ${actor} and id = ${event.id}`
        return { outcome: after, next: nextWakes, repeated: false }
      }))
      if (result.repeated) return { ...result.outcome, repeated: true }
      outcome = result.outcome
      pending = result.next
      expectedRound = round + 1
    }
  } catch (error) {
    // Failed while the wakes are still pending: give the lease back, so a retry can finish them at once.
    await pg
      .transaction(async (tx) => {
        const [row] = await tx<{ outcome: Stored | null }[]>`
          select outcome from handled_events where actor = ${actor} and id = ${event.id} for update`
        if (row?.outcome?.agentLease?.by !== me) return
        const { agentLease, ...released } = row.outcome
        void agentLease
        await tx`update handled_events set outcome = ${tx.json(released as never)} where actor = ${actor} and id = ${event.id}`
      })
      .catch(() => {})
    throw error
  }
  return { ...outcome, repeated: recorded.repeated }
}
