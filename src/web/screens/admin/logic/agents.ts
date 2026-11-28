// Agent control on the admin dashboard (design/screens/Agent-Control,
// Agent-Session, Nav-Admin): which cases the agent works on live, what state
// each is in, and what the screen may offer. Pure, no React. Casework enforces
// the same rules (src/domain/agents); the screen only shows what will work.
import { ACTION_EVENTS, AGENT_SWITCHES, ALL_ON, lastUndoable, type ActionEvent, type AgentSwitch, type ToolMode, type Undoable } from '../../../../domain/agents'
import type { Tables } from '../../../../domain/db.types'
import type { CaseRow, JobRow } from './cases'
import type { MessageRow } from './timeline'

export type SwitchRow = Tables<'agent_switches'>
export type ToolRow = Tables<'agent_tools'>
export type HeldRow = Tables<'agent_held_actions'>
export type ActionEventRow = Pick<Tables<'events'>, 'id' | 'case_id' | 'kind' | 'summary' | 'data' | 'occurred_at'>

/** The switches as rows say them; a missing row is on. */
export function switchesOf(rows: readonly Pick<SwitchRow, 'agent' | 'is_on'>[]): Record<AgentSwitch, boolean> {
  const on = { ...ALL_ON.switches }
  for (const r of rows) if ((AGENT_SWITCHES as readonly string[]).includes(r.agent)) on[r.agent as AgentSwitch] = r.is_on
  return on
}

/** A tool's setting; a tool without a row is on, with no limit. */
export function toolSettingOf(rows: readonly ToolRow[], tool: string): { mode: ToolMode; maxPerStay: number | null } {
  const row = rows.find((r) => r.tool === tool)
  return row ? { mode: row.mode, maxPerStay: row.max_per_stay } : { mode: 'on', maxPerStay: null }
}

/**
 * How a live case stands for Agent control, most urgent first:
 *   approval   the agent holds an action for a person
 *   paused     a colleague paused the agent on this case
 *   off        the agent for this conversation is switched off (or all are)
 *   needs_you  the agent handed it to a person; nobody took it yet
 *   waiting    waiting on the guest
 *   working    the agent is on it
 */
export type LiveStatus = 'approval' | 'paused' | 'off' | 'needs_you' | 'waiting' | 'working'

export type LiveCase = {
  c: CaseRow
  channel: 'chat' | 'voice'
  held: HeldRow[]
  status: LiveStatus
  /** The agent's newest action on the case, for "Doing now". */
  doing: string | null
}

const ORDER: Record<LiveStatus, number> = { approval: 0, paused: 1, off: 2, needs_you: 3, waiting: 4, working: 5 }

/** The channel the guest used last on this stay: voice once they spoke, chat otherwise. */
function channelOf(messages: readonly MessageRow[], reservationId: string | null): 'chat' | 'voice' {
  const last = messages.filter((m) => m.reservation_resource_id === reservationId && m.author_kind === 'guest').at(-1)
  return last?.channel === 'voice' ? 'voice' : 'chat'
}

/**
 * The cases the agent works on now: open (not resolved) and no colleague took
 * the conversation over. Cases waiting for approval first, then by status,
 * newest first within one status. `actions`: the agent's actions, any order.
 */
export function liveCases(
  cases: readonly CaseRow[],
  held: readonly HeldRow[],
  messages: readonly MessageRow[],
  actions: readonly ActionEventRow[],
  switches: Record<AgentSwitch, boolean>,
): LiveCase[] {
  const newestAction = new Map<string, ActionEventRow>()
  for (const a of actions) {
    if (a.kind !== ACTION_EVENTS.called || !a.case_id) continue
    const seen = newestAction.get(a.case_id)
    if (!seen || a.occurred_at > seen.occurred_at) newestAction.set(a.case_id, a)
  }
  return cases
    .filter((c) => c.status !== 'resolved' && c.taken_over_by_id === null)
    .map((c) => {
      const channel = channelOf(messages, c.reservation_resource_id)
      const waiting = held.filter((h) => h.case_id === c.id && h.status === 'held')
      const off = !switches.all || !switches[channel === 'voice' ? 'voice' : 'guest_chat']
      const status: LiveStatus = waiting.length
        ? 'approval'
        : c.agent_paused_at
          ? 'paused'
          : off
            ? 'off'
            : c.status === 'needs_you'
              ? 'needs_you'
              : c.status === 'waiting_on_guest'
                ? 'waiting'
                : 'working'
      return { c, channel, held: waiting, status, doing: newestAction.get(c.id)?.summary ?? null }
    })
    .sort((a, b) => ORDER[a.status] - ORDER[b.status] || b.c.created_at.localeCompare(a.c.created_at))
}

export type LiveFilter = 'all' | 'approval' | 'voice' | 'paused'

export function filterLive(live: readonly LiveCase[], filter: LiveFilter): LiveCase[] {
  switch (filter) {
    case 'all':
      return [...live]
    case 'approval':
      return live.filter((l) => l.status === 'approval')
    case 'voice':
      return live.filter((l) => l.channel === 'voice')
    case 'paused':
      return live.filter((l) => l.status === 'paused' || l.status === 'off')
  }
}

/** The numbers on the nav card and the page head. */
export function agentCounts(live: readonly LiveCase[]) {
  return {
    live: live.length,
    chat: live.filter((l) => l.channel === 'chat').length,
    voice: live.filter((l) => l.channel === 'voice').length,
    paused: live.filter((l) => l.status === 'paused' || l.status === 'off').length,
    /** Cases with an action waiting for a person. */
    needsYou: live.filter((l) => l.status === 'approval').length,
  }
}

/**
 * What the agent did that Undo would reverse on this case: a job it opened
 * that is still open. Null when there is nothing that can be undone (a sent
 * message cannot be unsent), so the screen offers no Undo.
 */
export function undoableOn(caseId: string, actions: readonly ActionEventRow[], jobs: readonly Pick<JobRow, 'id' | 'status'>[]): Undoable | null {
  const open = new Set(jobs.filter((j) => j.status !== 'done' && j.status !== 'cancelled').map((j) => j.id))
  return lastUndoable(actions.filter((a) => a.case_id === caseId) as ActionEvent[], open)
}

/** How often the agent used each tool on these cases (one stay's), from its recorded calls. */
export function usesByTool(actions: readonly ActionEventRow[], caseIds: readonly string[]): Map<string, number> {
  const uses = new Map<string, number>()
  for (const a of actions) {
    if (a.kind !== ACTION_EVENTS.called || !a.case_id || !caseIds.includes(a.case_id)) continue
    const call = (a.data as { call?: unknown } | null)?.call
    if (typeof call === 'string') uses.set(call, (uses.get(call) ?? 0) + 1)
  }
  return uses
}

export type SessionItem =
  | { type: 'message'; key: string; at: string; from: 'guest' | 'agent' | 'colleague'; author: string; body: string }
  /** A call of the agent's: ran, refused, only suggested, or not made because the agent was off. */
  | { type: 'call'; key: string; at: string; tool: string | null; summary: string; status: 'done' | 'undone' | 'refused' | 'suggested' | 'stopped' }
  | { type: 'line'; key: string; at: string; summary: string }

const CALL_KINDS: Record<string, 'done' | 'refused' | 'suggested' | 'stopped'> = {
  [ACTION_EVENTS.called]: 'done',
  [ACTION_EVENTS.refused]: 'refused',
  [ACTION_EVENTS.suggested]: 'suggested',
  [ACTION_EVENTS.heldBack]: 'stopped',
}

/** Kinds Agent-Session leaves out: a held call shows as its own card, a draft replaced is noise. */
const QUIET = new Set(['agent_held', 'draft_replaced'])

/**
 * One case as Agent-Session shows it: the chat (no drafts, no internal notes)
 * and every call of the agent, in the order they happened.
 */
export function sessionItems(caseId: string, messages: readonly MessageRow[], events: readonly Tables<'events'>[]): SessionItem[] {
  const undone = new Set(events.filter((e) => e.kind === ACTION_EVENTS.undone).map((e) => String((e.data as { eventId?: unknown } | null)?.eventId)))
  const items: (SessionItem & { order: number })[] = []
  for (const m of messages) {
    if (m.case_id !== caseId || m.draft_status !== null || m.visibility !== 'guest') continue
    if (m.author_kind !== 'guest' && m.author_kind !== 'agent' && m.author_kind !== 'colleague') continue
    const author = m.author_kind === 'guest' ? 'Guest' : m.author_kind === 'agent' ? 'Agent' : (m.author_name ?? 'Colleague')
    items.push({ type: 'message', key: `m-${m.id}`, at: m.created_at, from: m.author_kind, author, body: m.body, order: 0 })
  }
  for (const e of events) {
    if (e.case_id !== caseId || e.visibility !== 'internal' || QUIET.has(e.kind)) continue
    const kind = CALL_KINDS[e.kind]
    if (kind) {
      const call = (e.data as { call?: unknown } | null)?.call
      const status = kind === 'done' && undone.has(String(e.id)) ? 'undone' : kind
      items.push({ type: 'call', key: `e-${e.id}`, at: e.occurred_at, tool: typeof call === 'string' ? call : null, summary: e.summary, status, order: 1 })
    } else {
      items.push({ type: 'line', key: `e-${e.id}`, at: e.occurred_at, summary: e.summary, order: 1 })
    }
  }
  return items
    .sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime() || a.order - b.order || a.key.localeCompare(b.key))
    .map(({ order, ...item }) => (void order, item))
}
