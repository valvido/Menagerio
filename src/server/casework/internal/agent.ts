// One decision of the agent: gather what it may know, ask the model once,
// check and run each tool call it proposes, then work out the case status.
import type { AgentContext, AgentJob, Trigger } from '../../agent/index.ts'
import type { Tx } from '../../postgres/index.ts'
import type { Ctx } from './context.ts'
import { refreshCase } from './jobs.ts'
import { partnersIn, type Stay } from './stay.ts'
import type { CaseRow } from './store.ts'
import { note, type AgentSession, type ToolCtx } from './tools.ts'

async function jobsOf(tx: Tx, caseIds: string[]): Promise<(AgentJob & { caseId: string })[]> {
  if (!caseIds.length) return []
  return tx<(AgentJob & { caseId: string })[]>`
    select cj.case_id as "caseId", j.id, j.kind::text, j.title, j.scope::text, j.status::text, j.urgency::text,
           j.due_at as "dueAt", t.name as "handedTo", j.booked_for as "bookedFor"
    from case_jobs cj join jobs j on j.id = cj.job_id join people t on t.id = j.handed_to_id
    where cj.case_id = any(${caseIds}) order by j.created_at`
}

async function contextFor(ctx: Ctx, session: AgentSession, partners: AgentContext['partners']): Promise<AgentContext> {
  const { tx } = ctx
  const { stay, kase } = session
  const [caseRow] = kase
    ? await tx<NonNullable<AgentContext['case']>[]>`
        select id, title, status::text, urgency::text, rule_id::text as "ruleId", handover_note as "handoverNote" from cases where id = ${kase.id}`
    : []
  const messages = stay
    ? (
        await tx<AgentContext['messages']>`
          select case when author_kind = 'partner' then 'system' else author_kind::text end as "from", body as text, created_at as at
          from messages
          where reservation_resource_id = ${stay.reservationId} and draft_status is null
            and (${kase?.id ?? null}::text is null or case_id = ${kase?.id ?? null} or case_id is null)
          order by created_at desc limit 20`
      ).reverse()
    : []
  const nearbyCases = stay?.buildingId
    ? await tx<{ caseId: string; title: string; unitName: string }[]>`
        select c.id as "caseId", c.title, u.name as "unitName" from cases c
        join reservations r on r.resource_id = c.reservation_resource_id
        join units u on u.resource_id = r.unit_resource_id
        join properties b on b.pms_id = u.parent_pms_id
        where b.resource_id = ${stay.buildingId} and c.status <> 'resolved' and c.reservation_resource_id <> ${stay.reservationId}
        order by c.created_at`
    : []
  const jobs = await jobsOf(tx, [...(kase ? [kase.id] : []), ...nearbyCases.map((c) => c.caseId)])
  const rules = await tx<AgentContext['rules']>`
    select id::text, category::text, title, applies_when as "appliesWhen", agent_does as "agentDoes",
           tell_guest as "tellGuest", hand_to_person as "handToPerson"
    from rules where status = 'active' order by category, title`
  const strip = (job: AgentJob & { caseId: string }): AgentJob => {
    const { caseId, ...rest } = job
    void caseId
    return rest
  }
  return {
    now: session.now.toISOString(),
    trigger: session.trigger,
    mode: session.mode,
    stay,
    case: caseRow ?? null,
    jobs: jobs.filter((j) => j.caseId === kase?.id).map(strip),
    messages,
    nearby: nearbyCases.map((c) => ({ ...c, jobs: jobs.filter((j) => j.caseId === c.caseId).map(strip) })),
    rules,
    partners,
  }
}

/**
 * Wakes the agent for one trigger. While the agent holds the conversation its
 * words go to the guest; while a colleague holds it (or the case waits for
 * one) they become drafts, and actions that change work are only suggested.
 */
export async function askAgent(ctx: Ctx, input: { trigger: Trigger; stay: Stay | null; kase: CaseRow | null; guestMessageId?: string | null }) {
  const { kase } = input
  const colleagueHolds = Boolean(kase?.taken_over_by_id)
  const session: AgentSession = {
    trigger: input.trigger,
    mode: kase && (colleagueHolds || kase.status === 'needs_you') ? 'draft' : 'reply',
    stay: input.stay,
    kase,
    guestMessageId: input.guestMessageId ?? null,
    partnerIds: [],
    now: new Date(ctx.event.at),
  }
  const partners = input.stay ? await partnersIn(ctx.tx, input.stay.city) : []
  session.partnerIds = partners.map((p) => p.id)
  const tools = ctx.agent.tools
  const calls = await ctx.agent.model.decide(await contextFor(ctx, session, partners), tools)
  const toolCtx: ToolCtx = { ...ctx, session }

  for (const call of calls) {
    const tool = tools.find((t) => t.name === call.name)
    if (!tool) {
      await note(toolCtx, 'agent_tool_refused', `Unknown tool ${call.name}`, { call: call.name })
      continue
    }
    const args = tool.parameters.safeParse(call.args)
    if (!args.success) {
      await note(toolCtx, 'agent_tool_refused', `Refused ${call.name}: ${args.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`, { call: call.name })
      continue
    }
    if (colleagueHolds && tool.whileColleagueHolds === 'suggest') {
      await note(toolCtx, 'agent_suggested', `Agent suggests: ${call.name}`, { call: call.name, args: args.data as Record<string, unknown> })
      continue
    }
    await tool.run(toolCtx, args.data as never)
  }
  if (session.kase) await refreshCase(ctx, session.kase.id)
}
