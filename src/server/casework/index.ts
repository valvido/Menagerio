// casework.handle(event): every change to a case goes through here. Words
// follow GLOSSARY.md; the event and outcome types live in src/domain/events.
import { outcomeForSender, type CaseEvent, type CaseOutcome } from '../../domain/events/index.ts'
import type { AgentModel } from '../agent/index.ts'
import type { Pg } from '../postgres/index.ts'
import { handleEvent } from './internal/handle.ts'
import { findAnotherPlace } from './internal/moves.ts'
import { createStamps } from './internal/store.ts'
import { followWorkflowTool, type WorkflowChoice } from './internal/runtime.ts'
import { CORE_TOOLS, type Tool } from './internal/tools.ts'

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
export type { WorkflowChoice } from './internal/runtime.ts'
export { insertEvent as addToTimeline, type ActorRow } from './internal/store.ts'

export type Casework = {
  /**
   * Handles one event and answers what changed.
   *
   * - Idempotent per sender and event id: a repeat changes nothing and answers
   *   the stored outcome with `repeated: true`.
   * - Everything the event changes (messages, cases, jobs, events) commits in
   *   one transaction before it resolves; one guest's conversation and one job
   *   are handled one event at a time.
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
 */
export function createCasework(deps: { pg: Pg; model: AgentModel; tools?: Tool[]; workflows?: WorkflowChoice }): Casework {
  const agent = { model: deps.model, tools: [...CORE_TOOLS, followWorkflowTool, findAnotherPlace, ...(deps.tools ?? [])], workflows: deps.workflows }
  const stamps = createStamps()
  return {
    handle: async (event) => outcomeForSender(await handleEvent(deps.pg, { ...agent, stamps }, event), event.actor),
  }
}
