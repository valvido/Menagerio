// The model seam: the agent's reasoning, in domain words. Casework hands it
// what it knows about a case and the tools it may use; the model answers with
// the tool calls it proposes. Casework checks every call before it acts.
import type { z } from 'zod'
import type { ReplyStatus } from '../../domain/building/index.ts'
import type { AgentLevel, Limits } from '../../domain/workflows/index.ts'
import { geminiModel } from './internal/gemini.ts'
import { scriptedModel } from './internal/scripted.ts'

export { scriptedModel } from './internal/scripted.ts'
export { instructionsFor } from './internal/gemini.ts'

/** A tool the agent may call: its name, what it does, and its arguments. */
export type ToolSpec = { name: string; description: string; parameters: z.ZodType }

/** One tool call the model proposes. The arguments are unchecked until casework parses them. */
export type ToolCall = { name: string; args: unknown }

/** What woke the agent. */
export type Trigger =
  /** `photos`: what the guest attached (storage paths); the model sees the images themselves (seeingPhotos). */
  | { kind: 'guest_message'; text: string; channel: 'chat' | 'voice'; photos?: string[] }
  /** A job serving the case moved on; guestLine is what the guest may hear. */
  | { kind: 'job_update'; jobTitle: string; guestLine: string | null; allJobsDone: boolean }
  /** A smart lock reported a problem. */
  | { kind: 'device'; lockName: string; report: 'battery_critical' | 'code_used' | 'unreachable'; batteryLevel: number | null }
  /** An outside company called, texted or emailed about the case, e.g. a technician offering times for a job. */
  | {
      kind: 'partner_report'
      from: string
      channel: 'phone' | 'sms' | 'email'
      text: string
      jobId: string | null
      /**
       * Set only when our own building service reported the building management's answer
       * (actor system/building), never from the text: the one partner report the guest hears.
       */
      buildingAnswer?: { status: ReplyStatus; when: string | null }
    }
  /** A job serving the case ran past its due time, or an urgent or high job nobody took within 15 minutes. */
  | { kind: 'job_timer'; jobId: string; jobTitle: string; reason: 'overdue' | 'not_taken' }
  /** A workflow step's wait ran out (or the workflow ran too long), and the run goes on. */
  | { kind: 'workflow_timer'; stepTitle: string }
  /** A colleague in Guest Communication told the agent what to do on the case (Agent control). */
  | { kind: 'colleague_instruction'; text: string }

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
  messages: { from: 'guest' | 'agent' | 'colleague' | 'system'; text: string; at: string; photos?: number }[]
  /**
   * Open cases of other guests in the same building: one building problem may
   * already be known. Only the unit, the short title the guest sees (e.g.
   * "Heating") and the kind of work open, never the other guest's words.
   */
  nearby: { caseId: string; guestTitle: string; unitName: string; jobs: Pick<AgentJob, 'id' | 'kind' | 'scope' | 'status'>[] }[]
  /**
   * The agent's voice from the Playbook, in Guest Communication's words: how
   * it sounds to guests (tone, length, what to leave out, punctuation). Null:
   * none written. It shapes the words of replies and drafts, never what the
   * agent does, and never the safety and visibility rules.
   */
  voice?: string | null
  /** The Playbook's active rules. */
  rules: { id: string; category: string; title: string; appliesWhen: string; agentDoes: string; tellGuest: string | null; handToPerson: string | null }[]
  /**
   * Who is who for this stay (package 31): Arbio's teams and colleagues with
   * when they work, the city's technicians, cleaning partner and cleaners, and
   * the building's owner and building management. Ids are what sendEmail takes;
   * `email.may` says whether the agent may email them, and if not why.
   */
  directory?: {
    id: string
    name: string
    role: 'team' | 'colleague' | 'technician' | 'cleaning_partner' | 'cleaner' | 'owner' | 'building_management'
    team: string | null
    about: string
    availability: string | null
    languages: string[]
    email: { may: true } | { may: false; why: string }
  }[]
  /** Outside companies in the stay's city the agent may dispatch a job to. */
  partners: { id: string; name: string; description: string }[]
  /**
   * What the Playbook's brain knows that matters here: the brief for the
   * guest's unit (with what it inherits from its building, property and city)
   * on the topic the guest writes about. Door and key box codes and wifi
   * passwords are hidden. Internal: guests hear only what they need.
   */
  knowledge?: {
    /** The unit and the layers above it. */
    about: string
    /** What the guest's message is about, when the Playbook has a topic for it. */
    topic: string | null
    /** Entries that disagree, are out of date, do not work or keep coming back: do not rely on them as they are. */
    checkFirst: { what: string; why: string; nodeIds: string[] }[]
    /** What an email to the ops mailbox announced for this place, newest first. */
    announcements: { id: string; title: string; text: string; receivedAt: string | null; takesEffect: string | null; about: string }[]
    /** Equipment, place facts, knowledge entries and past jobs, the most specific first. */
    facts: { id: string; kind: string; title: string; text: string; date: string | null; from: string; status: string | null; needsChecking: boolean }[]
    /** Who acts here: the team for the topic, who is on call, outside companies, the owner, the building management. */
    whoActs: { name: string; role: string; about: string }[]
  }
  /**
   * The Playbook's live workflows that could apply, offered when a guest
   * writes about a case that never followed one. When one applies, the agent
   * calls followWorkflow with its id and the workflow's steps do the rest.
   */
  workflows?: { id: string; name: string; topic: string; condition: string }[]
  /**
   * What colleagues in Guest Communication told the agent to do on this case,
   * oldest first. They come before the Playbook's rules.
   */
  instructions?: { text: string; at: string }[]
  /** Set when the agent works one step of a workflow: what this step asks of it. Only that step's tools are offered. */
  step?: {
    workflow: string
    title: string
    kind: 'ask_guest' | 'branch' | 'agent_decides' | 'check_wait'
    /** What to do, in plain words: the question, the condition, the goal. */
    instructions: string
    limits: Limits
  }
}

/** An image the model looks at, e.g. a photo the guest attached. */
export type Image = { type: 'image/jpeg' | 'image/png' | 'image/webp'; bytes: Uint8Array }

/**
 * How one decision runs: the agent level (model and thinking), how long it may
 * take, and the images the model looks at (seeingPhotos fills them).
 */
export type DecideOptions = { level?: AgentLevel; timeoutMs?: number; images?: Image[] }

export type AgentModel = {
  name: string
  /** One decision: the tool calls the agent proposes, in order. */
  decide(context: AgentContext, tools: ToolSpec[], options?: DecideOptions): Promise<ToolCall[]>
}

/**
 * The model, looking at the photos the guest attached to the message it
 * decides on: `load` reads each one (null: gone, decided without it). Other
 * triggers, and messages without photos, go to the model as they are.
 */
export function seeingPhotos(model: AgentModel, load: (path: string) => Promise<Image | null>): AgentModel {
  return {
    name: model.name,
    async decide(context, tools, options) {
      const paths = context.trigger.kind === 'guest_message' ? (context.trigger.photos ?? []) : []
      if (paths.length === 0) return model.decide(context, tools, options)
      const images = (await Promise.all(paths.map(load))).filter((image): image is Image => image !== null)
      return model.decide(context, tools, { ...options, images })
    },
  }
}

/** The real Gemini model when GEMINI_API_KEY is set, the scripted one otherwise. */
export function createAgentModel(env: NodeJS.ProcessEnv = process.env): AgentModel {
  return env.GEMINI_API_KEY
    ? geminiModel({
        apiKey: env.GEMINI_API_KEY,
        model: env.GEMINI_MODEL || 'gemini-4-neon',
        // Workflows pick a level per step; each may run on its own model (same model by default, more or less thinking).
        models: { fast: env.GEMINI_MODEL_FAST || undefined, careful: env.GEMINI_MODEL_CAREFUL || undefined },
        fallback: scriptedModel,
      })
    : scriptedModel
}
