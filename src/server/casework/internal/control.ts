// Agent control as casework reads and enforces it: the switches, the tool
// settings and the case's pause and level (src/domain/agents decides what they
// mean), calls held for a person, and the record of every call that ran.
import { ACTION_EVENTS, ALL_ON, ALWAYS_ON, AGENT_SWITCHES, describeCallForTimeline, gateCall, type AgentSwitch, type Controls, type Gate, type ToolSetting } from '../../../domain/agents/index.ts'
import type { AgentLevel } from '../../../domain/workflows/index.ts'
import type { Tx } from '../../postgres/index.ts'
import { AGENT } from './context.ts'
import { insertEvent } from './store.ts'
import type { ToolCtx } from './tools.ts'

/** What agent control says for one decision, read in the transaction `tx`; `caseId` null without a case. */
export async function loadControls(tx: Tx, caseId: string | null, options: { beforeActing?: boolean } = {}): Promise<Controls> {
  // Before the agent acts (after its case lock): read the switches FOR SHARE, so a Stop all or a switch
  // still committing is waited for and seen. Stop all never waits on a case lock (skip locked): no deadlock.
  const switches = options.beforeActing
    ? await tx<{ agent: string; is_on: boolean }[]>`select agent, is_on from agent_switches for share`
    : await tx<{ agent: string; is_on: boolean }[]>`select agent, is_on from agent_switches`
  const tools = await tx<{ tool: string; mode: ToolSetting['mode']; max_per_stay: number | null }[]>`select tool, mode::text, max_per_stay from agent_tools`
  const [kase] = caseId
    ? await tx<{ paused: boolean; level: AgentLevel | null }[]>`select agent_paused_at is not null as paused, agent_level::text as level from cases where id = ${caseId}`
    : []
  const on = { ...ALL_ON.switches }
  for (const s of switches) if ((AGENT_SWITCHES as readonly string[]).includes(s.agent)) on[s.agent as AgentSwitch] = s.is_on
  return {
    switches: on,
    tools: Object.fromEntries(tools.map((t) => [t.tool, { mode: t.mode, maxPerStay: t.max_per_stay }])),
    case: kase ? { paused: kase.paused, level: kase.level } : null,
  }
}

/** A tool that fetches from outside before deciding, or ends the decision, cannot wait for a person. */
export const mayAsk = (tool: { name: string; fetch?: unknown; endsDecision?: boolean }) => !tool.fetch && !tool.endsDecision && (ALWAYS_ON[tool.name]?.mayAsk ?? true)

/** How often the agent used `tool` for this stay so far: its recorded calls on the stay's cases. */
export async function usedThisStay(tx: Tx, reservationId: string | null, tool: string): Promise<number> {
  if (!reservationId) return 0
  const [row] = await tx<{ n: number }[]>`
    select count(*)::int as n from events e join cases c on c.id = e.case_id
    where c.reservation_resource_id = ${reservationId} and e.kind = ${ACTION_EVENTS.called} and e.data ->> 'call' = ${tool}`
  return row?.n ?? 0
}

/** What agent control does with a call to `tool` in this decision (src/domain/agents gateCall). */
export async function gateFor(ctx: ToolCtx, tool: string): Promise<Gate> {
  const { session } = ctx
  const limited = session.controls.tools[tool]?.maxPerStay != null
  const reservationId = session.stay?.reservationId ?? session.kase?.reservation_resource_id ?? null
  return gateCall(session.controls, tool, limited ? await usedThisStay(ctx.tx, reservationId, tool) : 0)
}

/** What the agent knew when it decided: stored with a held call, so approving runs it as the agent would have. */
export type HeldWake = {
  trigger: ToolCtx['session']['trigger']
  guestMessageId: string | null
  lockId: string | null
  partnerIds: string[]
}

/**
 * Holds a call for a person instead of running it: a held action on the case
 * (Approve runs it) and a line on the timeline. False when there is no case to
 * hold it on.
 */
export async function holdCall(ctx: ToolCtx, tool: string, args: Record<string, unknown>, why: string): Promise<boolean> {
  const { session } = ctx
  const kase = session.kase
  if (!kase) return false
  const wake: HeldWake = { trigger: session.trigger, guestMessageId: session.guestMessageId, lockId: session.lockId, partnerIds: session.partnerIds }
  const at = ctx.stamp()
  await ctx.tx`
    insert into agent_held_actions (case_id, tool, args, why, wake, created_at)
    values (${kase.id}, ${tool}, ${ctx.tx.json(args as never)}, ${why}, ${ctx.tx.json(wake as never)}, ${at})`
  await insertEvent(ctx.tx, { caseId: kase.id, kind: 'agent_held', actor: AGENT, visibility: 'internal', summary: `Waiting for a person: ${describeCallForTimeline(tool, args)}`, why, data: { call: tool } }, at)
  ctx.out.changedCase(kase.id)
  return true
}

/** One call the agent ran, on the case's timeline (or the job's, without a case): the action log and the limits read it. */
export async function recordCall(ctx: ToolCtx, tool: string, summary: string, data: Record<string, unknown>) {
  const caseId = ctx.session.kase?.id ?? null
  const undo = data.undo as { jobId?: string } | undefined
  const jobId = caseId ? null : (undo?.jobId ?? null)
  if (!caseId && !jobId) return
  // The timeline is read by Property Management on cases their jobs serve: no call arguments there (a reply's words).
  const { args, ...safe } = data
  void args
  await insertEvent(ctx.tx, { caseId, jobId, kind: ACTION_EVENTS.called, actor: AGENT, visibility: 'internal', summary, data: { ...safe, call: tool } }, ctx.stamp())
}

/** The held calls of a case that wait for a person: dismissed by `personId` (a stop, or an instruction instead). */
export async function dismissHeld(tx: Tx, caseId: string, personId: string, at: Date, only?: string) {
  await tx`
    update agent_held_actions set status = 'dismissed', decided_by_id = ${personId}, decided_at = ${at}
    where case_id = ${caseId} and status = 'held' and (${only ?? null}::uuid is null or id = ${only ?? null}::uuid)`
}
