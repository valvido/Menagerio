// The model seam: the agent's reasoning, in domain words. Casework hands it
// what it knows about a case and the tools it may use; the model answers with
// the tool calls it proposes. Casework checks every call before it acts.
import type { z } from 'zod'
import { geminiModel } from './internal/gemini.ts'
import { scriptedModel } from './internal/scripted.ts'

export { scriptedModel } from './internal/scripted.ts'

/** A tool the agent may call: its name, what it does, and its arguments. */
export type ToolSpec = { name: string; description: string; parameters: z.ZodType }

/** One tool call the model proposes. The arguments are unchecked until casework parses them. */
export type ToolCall = { name: string; args: unknown }

/** What woke the agent. */
export type Trigger =
  | { kind: 'guest_message'; text: string; channel: 'chat' | 'voice' }
  /** A job serving the case moved on; guestLine is what the guest may hear. */
  | { kind: 'job_update'; jobTitle: string; guestLine: string | null; allJobsDone: boolean }
  /** A smart lock reported a problem. */
  | { kind: 'device'; lockName: string; report: 'battery_critical' | 'code_used' | 'unreachable'; batteryLevel: number | null }
  /** An outside company called, texted or emailed about the case, e.g. a technician offering times for a job. */
  | { kind: 'partner_report'; from: string; channel: 'phone' | 'sms' | 'email'; text: string; jobId: string | null }
  /** A job serving the case ran past its due time, or an urgent or high job nobody took within 15 minutes. */
  | { kind: 'job_timer'; jobId: string; jobTitle: string; reason: 'overdue' | 'not_taken' }

export type AgentJob = {
  id: string
  kind: string
  title: string
  scope: string
  status: string
  /** What a waiting job waits for, e.g. "decision": Property Management chooses between its options. */
  waitingFor: string | null
  urgency: string
  dueAt: string
  handedTo: string
  /** The colleague who holds the job; null: not taken yet. */
  heldBy: string | null
  /** The outside company doing the work, if any. */
  dispatchedTo: string | null
  bookedFor: string | null
}

/** Everything the agent may know for one decision. Internal: never shown to guests as is. */
export type AgentContext = {
  now: string
  trigger: Trigger
  /**
   * reply: the agent talks to the guest, also while the case waits for a
   * person (case.status needs_you) and nobody took over yet. draft: a colleague
   * holds the conversation; the agent's words become drafts.
   */
  mode: 'reply' | 'draft'
  stay: {
    reservationId: string
    guestName: string
    unitId: string
    unitName: string
    buildingId: string | null
    city: 'Berlin' | 'Vienna'
    arrivalDate: string
    departureDate: string
    lifecycleState: string
  } | null
  case: { id: string; title: string; status: string; urgency: string; ruleId: string | null; handoverNote: string | null } | null
  jobs: AgentJob[]
  /** The latest messages of the conversation, oldest first, starting with what was written on the booking channel before this app. */
  messages: { from: 'guest' | 'agent' | 'colleague' | 'system'; text: string; at: string }[]
  /**
   * Open cases of other guests in the same building: one building problem may
   * already be known. Only the unit, the short title the guest sees (e.g.
   * "Heating") and the kind of work open, never the other guest's words.
   */
  nearby: { caseId: string; guestTitle: string; unitName: string; jobs: Pick<AgentJob, 'id' | 'kind' | 'scope' | 'status'>[] }[]
  /** The Playbook's active rules. */
  rules: { id: string; category: string; title: string; appliesWhen: string; agentDoes: string; tellGuest: string | null; handToPerson: string | null }[]
  /** Outside companies in the stay's city the agent may dispatch a job to. */
  partners: { id: string; name: string; description: string }[]
}

export type AgentModel = {
  name: string
  /** One decision: the tool calls the agent proposes, in order. */
  decide(context: AgentContext, tools: ToolSpec[]): Promise<ToolCall[]>
}

/** The real Gemini model when GEMINI_API_KEY is set, the scripted one otherwise. */
export function createAgentModel(env: NodeJS.ProcessEnv = process.env): AgentModel {
  return env.GEMINI_API_KEY
    ? geminiModel({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL || 'gemini-3.8-flash', fallback: scriptedModel })
    : scriptedModel
}
