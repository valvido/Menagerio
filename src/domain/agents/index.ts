// Agent control: what Guest Communication lets the agent do, live
// (design/screens/Agent-Control and Agent-Session). Pure, no I/O: the server
// enforces these decisions in casework, the admin screens show the same ones,
// so a button never offers what casework would refuse. Words follow GLOSSARY.md.
import type { AgentLevel } from '../workflows/index.ts'

/** The agents, by what woke them. Each can be switched off on its own; 'all' switches every one. */
export const AGENTS = ['guest_chat', 'voice', 'tickets', 'workflows'] as const
export type AgentKind = (typeof AGENTS)[number]
export type AgentSwitch = 'all' | AgentKind
export const AGENT_SWITCHES: readonly AgentSwitch[] = ['all', ...AGENTS]

export const AGENT_LABEL: Record<AgentKind, { name: string; does: string }> = {
  guest_chat: { name: 'Guest agent', does: 'Answers guests in the chat, opens cases, books extras' },
  voice: { name: 'Voice agent', does: 'Talks to guests by voice, and helps you on a call' },
  tickets: { name: 'Ticket agent', does: 'Acts on job updates, lock and partner reports; opens and updates jobs' },
  workflows: { name: 'Workflow runner', does: 'Runs the live workflows step by step' },
}

/** on: the agent uses the tool. ask: its call is held for a person. off: not offered, a call is refused. */
export const TOOL_MODES = ['on', 'ask', 'off'] as const
export type ToolMode = (typeof TOOL_MODES)[number]

/** The ticket agent's tools: switched off with it. */
export const TICKET_TOOLS: readonly string[] = ['openJob', 'updateJob', 'offerDecision']
/** The tool that starts a workflow run: switched off with the workflow runner. */
export const WORKFLOW_TOOLS: readonly string[] = ['followWorkflow']

/**
 * The tools that keep a guest answered: never switched off or limited, or a
 * guest could be left in silence with nobody told. A reply may still wait for
 * a person (it is held, and shows as waiting in Agent control); handing the
 * case to a person never waits.
 */
export const ALWAYS_ON: Readonly<Record<string, { mayAsk: boolean }>> = { reply: { mayAsk: true }, handToPerson: { mayAsk: false } }

/** One of the agent's tools, as the server lists it (GET /api/agents/tools). alwaysOn: cannot be switched off or limited. */
export type AgentToolInfo = { name: string; description: string; mayAsk: boolean; alwaysOn: boolean }

export type ToolSetting = { mode: ToolMode; maxPerStay: number | null }

/** Everything that decides what the agent may do in one decision. */
export type Controls = {
  switches: Record<AgentSwitch, boolean>
  /** Tools with a setting; a tool without one is on, with no limit. */
  tools: Record<string, ToolSetting>
  /** The case the decision is about: paused by a colleague, and the level they set (null: the default). Null without a case. */
  case: { paused: boolean; level: AgentLevel | null } | null
}

export const ALL_ON: Controls = {
  switches: { all: true, guest_chat: true, voice: true, tickets: true, workflows: true },
  tools: {},
  case: null,
}

/** What woke the agent, as far as control is concerned: the trigger's kind, its channel, and whether a workflow run acts. */
export type Waking = { trigger: string; channel?: 'chat' | 'voice'; run?: boolean }

/** Which agent acts on a wake. A colleague's instruction is for the guest agent. */
export function agentFor(waking: Waking): AgentKind {
  if (waking.run || waking.trigger === 'workflow_timer') return 'workflows'
  if (waking.trigger === 'guest_message') return waking.channel === 'voice' ? 'voice' : 'guest_chat'
  if (waking.trigger === 'colleague_instruction') return 'guest_chat'
  return 'tickets'
}

/**
 * Why the agent does not decide this wake, or null when it may: paused on the
 * case, all agents off, or the agent for this wake off. Casework then calls no
 * model and hands the case to a person instead.
 */
export function whyOff(controls: Controls, waking: Waking): string | null {
  if (controls.case?.paused) return 'The agent is paused on this case'
  if (!controls.switches.all) return 'All agents are paused'
  const agent = agentFor(waking)
  if (!controls.switches[agent]) return `${AGENT_LABEL[agent].name} is off`
  return null
}

/** A tool's setting as it applies: a tool that keeps guests answered stays on and unlimited, whatever is stored. */
const settingOf = (controls: Controls, tool: string): ToolSetting => {
  const stored = controls.tools[tool] ?? { mode: 'on', maxPerStay: null }
  const keep = ALWAYS_ON[tool]
  if (!keep) return stored
  return { mode: stored.mode === 'ask' && keep.mayAsk ? 'ask' : 'on', maxPerStay: null }
}

/** Why a tool is switched off right now (its own switch, or the agent it belongs to), or null. */
export function whySwitchedOff(controls: Controls, tool: string): string | null {
  if (settingOf(controls, tool).mode === 'off') return `${tool} is switched off`
  if (TICKET_TOOLS.includes(tool) && !controls.switches.tickets) return `${tool} is off with the ${AGENT_LABEL.tickets.name}`
  if (WORKFLOW_TOOLS.includes(tool) && !controls.switches.workflows) return `${tool} is off with the ${AGENT_LABEL.workflows.name}`
  return null
}

/** The tools offered to the model: every one not switched off. A tool over its limit is still offered, and refused on the timeline. */
export function offeredTools<T extends { name: string }>(tools: readonly T[], controls: Controls): T[] {
  return tools.filter((t) => whySwitchedOff(controls, t.name) === null)
}

export type Gate = { do: 'run' } | { do: 'hold'; why: string } | { do: 'refuse'; why: string }

/**
 * What happens to one call the agent proposes:
 *   refuse  the tool is switched off, or the stay used it `maxPerStay` times already
 *   hold    the tool asks a person first, or the case is set to Careful and the call writes to the guest
 *   run     anything else
 * `usedThisStay`: how often the agent used the tool for this stay so far.
 */
export function gateCall(controls: Controls, tool: string, usedThisStay: number): Gate {
  const off = whySwitchedOff(controls, tool)
  if (off) return { do: 'refuse', why: off }
  const setting = settingOf(controls, tool)
  if (setting.maxPerStay !== null && usedThisStay >= setting.maxPerStay) {
    return { do: 'refuse', why: `${tool} reached its limit of ${setting.maxPerStay} per stay` }
  }
  if (setting.mode === 'ask') return { do: 'hold', why: `${tool} asks a person first` }
  if (tool === 'reply' && controls.case?.level === 'careful') return { do: 'hold', why: 'Careful on this case: every message waits for a person' }
  return { do: 'run' }
}

// ---- The action log ------------------------------------------------------------------

/** Timeline kinds the agent's actions leave (casework writes them). */
export const ACTION_EVENTS = {
  /** The agent ran a tool call. data: { call, args, undo?: { jobId }, heldId?, approvedBy? } */
  called: 'agent_called',
  /** A call was refused: unknown tool, bad arguments, switched off, over its limit, or the tool's own rules. data: { call } */
  refused: 'agent_tool_refused',
  /** While a colleague held the conversation, the agent only suggested the call. data: { call } */
  suggested: 'agent_suggested',
  /** The agent was off and did not act; the case went to a person. */
  heldBack: 'agent_held_back',
  /** A colleague undid an action. data: { eventId } */
  undone: 'agent_action_undone',
} as const

export type ActionStatus = 'done' | 'waiting' | 'stopped' | 'undone' | 'refused' | 'suggested'

/** A timeline row, as the events table holds it. */
export type ActionEvent = { id: number | string; case_id: string | null; kind: string; summary: string; data: unknown; occurred_at: string }
/** A held action, as agent_held_actions holds it. */
export type HeldAction = { id: string; case_id: string; tool: string; why: string; status: 'held' | 'approved' | 'dismissed'; created_at: string; args: unknown }

export type ActionRow = { key: string; at: string; caseId: string | null; tool: string | null; summary: string; status: ActionStatus }

const dataOf = (e: { data: unknown }): Record<string, unknown> =>
  e.data && typeof e.data === 'object' && !Array.isArray(e.data) ? (e.data as Record<string, unknown>) : {}

const callOf = (e: ActionEvent): string | null => {
  const call = dataOf(e).call
  return typeof call === 'string' ? call : null
}

/** Ids of agent_called events a colleague undid. */
const undoneIds = (events: readonly ActionEvent[]) =>
  new Set(events.filter((e) => e.kind === ACTION_EVENTS.undone).map((e) => String(dataOf(e).eventId)))

/**
 * Every action of the agent, newest first: tool calls it ran (done, or undone
 * by a colleague), calls refused or only suggested, wakes it was off for
 * (stopped), and calls it holds for a person (waiting) or that a colleague
 * dismissed (stopped). An approved held call shows as the call it ran.
 */
export function actionLog(events: readonly ActionEvent[], held: readonly HeldAction[]): ActionRow[] {
  const undone = undoneIds(events)
  const rows: ActionRow[] = []
  for (const e of events) {
    const base = { key: `e-${e.id}`, at: e.occurred_at, caseId: e.case_id, summary: e.summary }
    switch (e.kind) {
      case ACTION_EVENTS.called:
        rows.push({ ...base, tool: callOf(e), status: undone.has(String(e.id)) ? 'undone' : 'done' })
        break
      case ACTION_EVENTS.refused:
        rows.push({ ...base, tool: callOf(e), status: 'refused' })
        break
      case ACTION_EVENTS.suggested:
        rows.push({ ...base, tool: callOf(e), status: 'suggested' })
        break
      case ACTION_EVENTS.heldBack:
        rows.push({ ...base, tool: null, status: 'stopped' })
        break
    }
  }
  for (const h of held) {
    if (h.status === 'approved') continue
    rows.push({ key: `h-${h.id}`, at: h.created_at, caseId: h.case_id, tool: h.tool, summary: h.why, status: h.status === 'held' ? 'waiting' : 'stopped' })
  }
  return rows.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime() || b.key.localeCompare(a.key))
}

/** What an undo would reverse: the job the agent opened. */
export type Undoable = { eventId: string; jobId: string; summary: string }

/**
 * The newest of the agent's actions on a case that can truly be reversed and
 * was not yet: a job it opened (cancelled on undo). Messages cannot be
 * unsent, so they are never undoable. `openJobIds`: jobs still open (neither
 * done nor cancelled); a job that is finished cannot be undone either.
 */
export function lastUndoable(events: readonly ActionEvent[], openJobIds: ReadonlySet<string>): Undoable | null {
  const undone = undoneIds(events)
  const candidates = events
    .filter((e) => e.kind === ACTION_EVENTS.called && !undone.has(String(e.id)))
    .sort((a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime() || Number(b.id) - Number(a.id))
  for (const e of candidates) {
    const undo = dataOf(e).undo as { jobId?: unknown } | undefined
    if (undo && typeof undo.jobId === 'string' && openJobIds.has(undo.jobId)) return { eventId: String(e.id), jobId: undo.jobId, summary: e.summary }
  }
  return null
}

/** A short line for a tool call: the tool and what it was about, for the log and the timeline. */
/** Arguments that carry what the guest is told or told us: never on the case timeline, which Property Management reads. */
const CONVERSATION_KEYS = new Set(['text', 'guestLine', 'note', 'draft'])

/**
 * A call as one line for the case timeline (`events`), which Property Management
 * can read on cases their jobs serve: without the words of the conversation.
 */
export function describeCallForTimeline(tool: string, args: unknown): string {
  const a = args && typeof args === 'object' ? (args as Record<string, unknown>) : {}
  return describeCall(tool, Object.fromEntries(Object.entries(a).filter(([k]) => !CONVERSATION_KEYS.has(k))))
}

export function describeCall(tool: string, args: unknown): string {
  const a = args && typeof args === 'object' ? (args as Record<string, unknown>) : {}
  const first = ['title', 'text', 'guestLine', 'note', 'door', 'jobId', 'change', 'until', 'checkOutTime', 'query']
    .map((k) => a[k])
    .find((v): v is string => typeof v === 'string' && v.trim().length > 0)
  if (!first) return tool
  const line = first.replace(/\s+/g, ' ').trim()
  return `${tool}: ${line.length > 90 ? `${line.slice(0, 89)}…` : line}`
}
