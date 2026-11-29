// casework.handle(event): every change to a case goes through here. Words
// follow GLOSSARY.md; the event and outcome types live in src/domain/events.
import { actorKey, outcomeForSender, type CaseEvent, type CaseOutcome } from '../../domain/events/index.ts'
import type { AgentModel } from '../agent/index.ts'
import type { Pg } from '../postgres/index.ts'
import { handleEvent, type HandleTiming } from './internal/handle.ts'
import { askForCompensation, giveCompensation } from './internal/compensation.ts'
import { bookTechnician, giveWifiDetails, sendEmailTool } from './internal/outreach.ts'
import { findAnotherPlace } from './internal/moves.ts'
import { bookParking } from './internal/parking.ts'
import { createStamps } from './internal/store.ts'
import { followWorkflowTool, type WorkflowChoice } from './internal/runtime.ts'
import { CORE_TOOLS, type Tool } from './internal/tools.ts'
import { mayAsk } from './internal/control.ts'
import { ALWAYS_ON, type AgentToolInfo } from '../../domain/agents/index.ts'

export {
  ensureCase,
  handCaseToPerson,
  note,
  openJobAsAgent,
  requestDone,
  sayToGuest,
  tool,
  updateJobAsAgent,
  type AgentSession,
  type StepResult,
  type Tool,
  type ToolCtx,
} from './internal/tools.ts'
export { teamFor, type Stay } from './internal/stay.ts'
export { requestMoney } from './internal/money.ts'
export { emailFor } from './internal/email.ts'
export { freeFlats, loadMoveStay } from './internal/moves.ts'
export type { WorkflowChoice } from './internal/runtime.ts'
export { insertEvent as addToTimeline, type ActorRow } from './internal/store.ts'
export { runOutWaits } from './internal/waits.ts'
export { holdsWaiting } from './internal/parking.ts'

export type Casework = {
  /**
   * Handles one event and answers what changed.
   *
   * - Idempotent per sender and event id: a repeat changes nothing and answers
   *   the stored outcome with `repeated: true`.
   * - What the event itself changes (messages, cases, jobs, events) commits in
   *   one transaction. The model then decides with no transaction open, and
   *   the agent's calls commit in another transaction, one per model round
   *   (at most 8). It resolves once all of them have committed. One guest's
   *   conversation and one job are written one transaction at a time, and a
   *   guest's message is decided on only once the agent finished their earlier one.
   * - Who holds the conversation decides the agent's words: replies to the
   *   guest while the agent holds it, drafts for the colleague who took over.
   * - A refusal (`outcome.refused`) changes nothing.
   * - Guests only ever get guest-visible content.
   * - A new case may follow a live workflow (the agent picks it); from then on
   *   the case's run holds the current step, pinned to the version it started
   *   with. A case that followed none drafts one when it is resolved.
   *
   * The event must come from parseEvent: its sender is trusted as is.
   * Throws only when the database fails.
   */
  handle(event: CaseEvent): Promise<CaseOutcome>
}

/**
 * `model`: the agent's reasoning (createAgentModel: Gemini with a key, scripted without).
 * `tools`: more tools for the agent, e.g. package 8's unlock and backup key, next to its own.
 * `workflows`: which live workflows new cases may follow: all ('live', the default), none
 * ('off': the agent always works freely), or only one (Try it plays a single workflow).
 * `timing`: how copies of an event and a guest's close messages wait for each other (tests hand in their own).
 */
export function createCasework(deps: { pg: Pg; model: AgentModel; tools?: Tool[]; workflows?: WorkflowChoice; timing?: Partial<HandleTiming> }): Casework {
  const agent = { model: deps.model, tools: allTools(deps.tools), workflows: deps.workflows }
  const stamps = createStamps()
  // Events this server is handling now. A sender that gives up waiting and sends the same event
  // again (the guest app does after a timeout) waits for that answer: the model thinks once.
  const inFlight = new Map<string, Promise<CaseOutcome>>()
  return {
    handle: async (event) => {
      const key = `${actorKey(event.actor)}\u0000${event.id}`
      const running = inFlight.get(key)
      if (running) return outcomeForSender({ ...(await running), repeated: true }, event.actor)
      const handled = handleEvent(deps.pg, { ...agent, stamps }, event, deps.timing)
      inFlight.set(key, handled)
      try {
        return outcomeForSender(await handled, event.actor)
      } finally {
        inFlight.delete(key)
      }
    },
  }
}

/** Every tool the agent has: its own, followWorkflow, and the ones added through createCasework({ tools }). */
const allTools = (more: Tool[] = []): Tool[] => [...CORE_TOOLS, followWorkflowTool, findAnotherPlace, askForCompensation, giveCompensation, sendEmailTool, bookTechnician, giveWifiDetails, bookParking, ...more]

/**
 * The agent's tools as Agent control lists them: name, what it does, and
 * whether it can be set to ask first. Pass the same `tools` as createCasework.
 */
export function agentToolCatalog(tools?: Tool[]): AgentToolInfo[] {
  return allTools(tools).map((t) => ({ name: t.name, description: t.description, mayAsk: mayAsk(t), alwaysOn: t.name in ALWAYS_ON }))
}
