// One decision of the agent, in three steps so the model never runs while a
// transaction holds locks:
//   1. the event's handler asks for the agent (wakeAgent): a wake is stored
//      with the event, in the event's transaction;
//   2. prepare reads what the agent may know (a short read, no locks) and the
//      model decides with no transaction open;
//   3. apply takes the locks again, looks at the case as it is now (a
//      colleague may have taken over meanwhile) and runs each checked call.
import { whyOff } from '../../../domain/agents/index.ts'
import type { PlaybookCitation } from '../../../domain/playbook/index.ts'
import type { Outcome } from '../../../domain/workflows/index.ts'
import type { AgentContext, AgentJob, ToolCall, Trigger } from '../../agent/index.ts'
import type { Tx } from '../../postgres/index.ts'
import { AGENT, type Ctx } from './context.ts'
import { loadControls } from './control.ts'
import { whenOff } from './supervision.ts'
import { refreshCase } from './jobs.ts'
import { knowledgeFor } from './knowledge.ts'
import { directoryFor } from './email.ts'
import { loadStay, partnersIn } from './stay.ts'
import { insertEvent, lockCase, lockOpenCase, lockReservation, newestRowOf, type CaseRow } from './store.ts'
import { withCaseOpening, type Planned } from './opening.ts'
import { applyRun, candidatesFor, type WorkflowChoice } from './runtime.ts'
import { CORE_TOOLS, ensureCase, runCalls, type AgentSession, type Fetched, type Tool, type ToolCtx } from './tools.ts'

/**
 * What woke the agent, stored with the event until the agent has acted.
 * `caseId` null: the guest has no open case yet (a guest message) or there is
 * none (a lock report).
 */
export type AgentWake = {
  trigger: Trigger
  reservationId: string | null
  caseId: string | null
  guestMessageId?: string | null
  /** The lock that reported, so a second report finds the job opened for the first. */
  lockId?: string | null
  /**
   * For the case's workflow run, on step `stepId`:
   *   step    the model works the step (ask the guest, branch, agent decides)
   *   check   the model checks whether the guest's message counts for the wait;
   *           if not, the agent answers it as usual
   *   resume  no model: the step ended with `outcome` ('deadline': the run is
   *           past its hand-over limit)
   */
  run?: { runId: string; stepId: string; do: 'step' | 'check' | 'resume'; outcome?: Outcome | 'deadline' }
  /**
   * The guest could not sign in and was verified in the "Can't get in?" chat:
   * recorded on their case once the agent acted, so the case is the one the
   * agent opened (with its urgency and jobs), or one opened for it if the agent did not.
   */
  signInTrouble?: { summary: string; why: string; data: Record<string, unknown> }
}

/** Asks for the agent once this event's transaction has committed. */
export function wakeAgent(ctx: Ctx, wake: AgentWake) {
  ctx.wakes.push(wake)
}

/**
 * A decision the model made, ready to apply; `fetched[i]` is what call i's
 * tool fetched before apply. `tools`: the tools it was offered (a workflow
 * step gets only its own). `timedOut`: the model ran past the step's time budget.
 */
export type AgentDecision = {
  wake: AgentWake
  calls: ToolCall[]
  partnerIds: string[]
  fetched?: (Fetched | undefined)[]
  tools?: Tool[]
  timedOut?: boolean
  /** Agent control kept the model from deciding: why (paused on the case, all off, this agent off). */
  off?: string
  /** Playbook Brain entries handed to the model for this decision, recorded as clickable citations. */
  citations?: PlaybookCitation[]
  knowledgeTopic?: string | null
}

/** What agent control needs to know about a wake (src/domain/agents whyOff). */
export const wakingOf = (wake: AgentWake) => ({
  trigger: wake.trigger.kind,
  ...(wake.trigger.kind === 'guest_message' ? { channel: wake.trigger.channel } : {}),
  run: Boolean(wake.run),
})

/**
 * Runs the tools' fetch for a decision's calls, with no transaction open: once
 * per tool (its first call with valid arguments). Never throws: an error
 * becomes the call's `{ ok: false }`.
 */
export async function fetchFor(tools: Tool[], calls: ToolCall[], context: AgentContext): Promise<(Fetched | undefined)[]> {
  const done = new Set<string>()
  const out: (Fetched | undefined)[] = []
  for (const call of calls) {
    const tool = tools.find((t) => t.name === call.name)
    const args = tool?.fetch && !done.has(tool.name) ? tool.parameters.safeParse(call.args) : null
    if (!tool?.fetch || !args?.success) {
      out.push(undefined)
      continue
    }
    done.add(tool.name)
    try {
      out.push({ ok: true, value: await tool.fetch(args.data as never, context) })
    } catch (error) {
      out.push({ ok: false, error: (error instanceof Error ? error.message : String(error)).slice(0, 300) })
    }
  }
  return out
}

async function jobsOf(tx: Tx, caseIds: string[]): Promise<(AgentJob & { caseId: string })[]> {
  if (!caseIds.length) return []
  return tx<(AgentJob & { caseId: string })[]>`
    select cj.case_id as "caseId", j.id, j.kind::text, j.title, j.scope::text, j.status::text, j.waiting_for::text as "waitingFor", j.urgency::text,
           j.due_at as "dueAt", t.name as "handedTo", h.name as "heldBy", d.name as "dispatchedTo", j.booked_for as "bookedFor"
    from case_jobs cj join jobs j on j.id = cj.job_id join people t on t.id = j.handed_to_id
    left join people h on h.id = j.held_by_id left join people d on d.id = j.dispatched_to_id
    where cj.case_id = any(${caseIds}) order by j.created_at`
}

const CORE_TOOL_NAMES = new Set(CORE_TOOLS.map((t) => t.name))

/**
 * The agent talks to the guest until a colleague takes over. A case in Needs
 * you that nobody took yet still gets answers: a guest is never left in silence.
 */
const modeOf = (kase: CaseRow | null): AgentSession['mode'] => (kase?.taken_over_by_id ? 'draft' : 'reply')

/** The case a wake is about, as it is now; null when there is none or it was resolved meanwhile. */
async function currentCase(tx: Tx, wake: AgentWake, lock: boolean): Promise<CaseRow | null> {
  if (wake.caseId) {
    const kase = lock
      ? await lockCase(tx, wake.caseId)
      : (
          await tx<CaseRow[]>`
            select id, reservation_resource_id, status, taken_over_by_id, needs_you_reason, handover_note from cases where id = ${wake.caseId}`
        )[0]
    return kase && kase.status !== 'resolved' ? kase : null
  }
  if (wake.trigger.kind !== 'guest_message' || !wake.reservationId) return null
  // The guest had no open case; another message may have opened one meanwhile.
  if (lock) return (await lockOpenCase(tx, wake.reservationId)) ?? null
  const [kase] = await tx<CaseRow[]>`
    select id, reservation_resource_id, status, taken_over_by_id, needs_you_reason, handover_note from cases
    where reservation_resource_id = ${wake.reservationId} and status <> 'resolved' order by updated_at desc, created_at desc limit 1`
  return kase ?? null
}

/**
 * Everything the agent may know for one decision. Other guests' cases in the
 * building carry only their unit, the short title they were given and what
 * kind of work is open: never their words. Null when the case was resolved
 * meanwhile and there is nothing to decide.
 */
export async function prepare(tx: Tx, wake: AgentWake, now: Date, workflows: WorkflowChoice = 'live'): Promise<{ context: AgentContext; partnerIds: string[] } | null> {
  const kase = await currentCase(tx, wake, false)
  if (wake.caseId && !kase) return null
  const stay = wake.reservationId ? await loadStay(tx, wake.reservationId) : null
  const partners = stay ? await partnersIn(tx, stay.city) : []
  const [caseRow] = kase
    ? await tx<NonNullable<AgentContext['case']>[]>`
        select id, title, status::text, urgency::text, rule_id::text as "ruleId", handover_note as "handoverNote" from cases where id = ${kase.id}`
    : []
  const messages = stay
    ? (
        await tx<(AgentContext['messages'][number] & { photos: number })[]>`
          select case when author_kind = 'partner' then 'system' else author_kind::text end as "from", body as text, created_at as at,
                 cardinality(photo_paths) as photos
          from messages
          where reservation_resource_id = ${stay.reservationId} and draft_status is null
            and (${kase?.id ?? null}::text is null or case_id = ${kase?.id ?? null} or case_id is null)
          order by created_at desc limit 20`
      )
        .reverse()
        // How many photos a message had, only where it had some.
        .map(({ photos, ...m }) => (photos ? { ...m, photos } : m))
    : []
  const channel = stay ? await channelHistory(tx, stay.reservationId, messages[0]?.at ?? now) : []
  const nearbyCases = stay?.buildingId
    ? await tx<{ caseId: string; guestTitle: string; unitName: string }[]>`
        select c.id as "caseId", c.guest_title as "guestTitle", u.name as "unitName" from cases c
        join reservations r on r.resource_id = c.reservation_resource_id
        join units u on u.resource_id = r.unit_resource_id
        join properties b on b.pms_id = u.parent_pms_id
        where b.resource_id = ${stay.buildingId} and c.status <> 'resolved' and c.reservation_resource_id <> ${stay.reservationId}
        order by c.created_at`
    : []
  const jobs = await jobsOf(tx, [...(kase ? [kase.id] : []), ...nearbyCases.map((c) => c.caseId)])
  const instructions = kase
    ? (
        await tx<{ text: string; at: Date }[]>`
          select data ->> 'text' as text, occurred_at as at from events
          where case_id = ${kase.id} and kind = 'agent_told' order by occurred_at desc limit 5`
      )
        .reverse()
        .map((i) => ({ text: i.text, at: new Date(i.at).toISOString() }))
    : []
  const rules = await tx<AgentContext['rules']>`
    select id::text, category::text, title, applies_when as "appliesWhen", agent_does as "agentDoes",
           tell_guest as "tellGuest", hand_to_person as "handToPerson"
    from rules where status = 'active' order by category, title`
  const [voice] = await tx<{ body: string }[]>`select body from agent_voices order by created_at desc limit 1`
  // A guest's new case may follow a live workflow: the agent checks which one applies.
  const candidates = wake.trigger.kind === 'guest_message' && !wake.run && stay && workflows !== 'off' ? await candidatesFor(tx, kase) : []
  const offered = typeof workflows === 'object' ? candidates.filter((w) => w.id === workflows.only) : candidates
  const strip = (job: AgentJob & { caseId: string }): AgentJob => {
    const { caseId, ...rest } = job
    void caseId
    return rest
  }
  const directory = stay ? await directoryFor(tx, stay) : []
  const knowledge = stay ? await knowledgeFor(tx, stay.unitId, [caseRow?.title ?? '', wake.trigger.kind === 'guest_message' ? wake.trigger.text : '']) : null
  return {
    partnerIds: partners.map((p) => p.id),
    context: {
      now: now.toISOString(),
      trigger: wake.trigger,
      mode: modeOf(kase),
      stay,
      case: caseRow ?? null,
      jobs: jobs.filter((j) => j.caseId === kase?.id).map(strip),
      messages: [...channel, ...messages],
      nearby: nearbyCases.map((c) => ({
        ...c,
        jobs: jobs.filter((j) => j.caseId === c.caseId).map(({ id, kind, scope, status }) => ({ id, kind, scope, status })),
      })),
      voice: voice?.body ?? null,
      rules,
      partners,
      ...(directory.length ? { directory } : {}),
      ...(knowledge ? { knowledge } : {}),
      ...(offered.length ? { workflows: offered } : {}),
      ...(instructions.length ? { instructions } : {}),
    },
  }
}

const CHANNEL_MESSAGES = 10

/** Arbio's booking and check-in templates: they carry the door and key box codes and nothing about a case. */
const CHECK_IN_TEMPLATES = 'Arbio (automatic message)'

/**
 * Door and key box codes reach a guest only through the door tools, which
 * check who may open which door and when, so the agent never sees one: a run
 * of four or more digits in Arbio's messages (e.g. "4471#", "code 8852") is
 * hidden. Digits that belong to a date, time or price stay.
 */
const hideCodes = (text: string) => text.replace(/(?<![\d\-:/]|\d[.,])\d{4,}#?(?![\d\-:/]|[.,]\d)/g, '[code]')

/**
 * What the guest and Arbio wrote on the booking channel before this app
 * (data pack: conversations), oldest first: the last few messages before
 * `before`. S01: Anna wrote at 07:48 that their son is two years old.
 */
async function channelHistory(tx: Tx, reservationId: string, before: Date | string): Promise<AgentContext['messages']> {
  const rows = await tx<{ incoming: boolean; automatic: boolean; sent_by: string | null; body: string | null; at: Date }[]>`
    select coalesce((m ->> 'isIncoming')::boolean, false) as incoming, coalesce((m ->> 'isAutomation')::boolean, false) as automatic,
           m ->> 'sentBy' as sent_by, m ->> 'body' as body, (m ->> 'date')::timestamptz as at
    from conversations c, jsonb_array_elements(c.doc -> 'messages') m
    where c.reservation_resource_id = ${reservationId} and (m ->> 'date')::timestamptz < ${new Date(before)}
      and m ->> 'sentBy' is distinct from ${CHECK_IN_TEMPLATES}
    order by (m ->> 'date')::timestamptz desc limit ${CHANNEL_MESSAGES}`
  return rows.reverse().map((r) => {
    const text = (r.body ?? '').slice(0, 1000)
    return {
      from: r.incoming ? 'guest' : r.automatic || r.sent_by === 'Auto-reply' ? 'system' : 'colleague',
      text: r.incoming ? text : hideCodes(text),
      at: r.at.toISOString(),
    }
  })
}

/** An open job opened for this lock's report, if any. */
export async function openLockJob(tx: Tx, lockId: string): Promise<string | null> {
  const [row] = await tx<{ id: string }[]>`
    select j.id from jobs j
    where j.status not in ('done', 'cancelled')
      and exists (select 1 from events e where e.job_id = j.id and e.kind = 'job_opened' and e.data ->> 'lockId' = ${lockId})
    order by j.created_at limit 1`
  return row?.id ?? null
}

/**
 * Runs one decision in the apply transaction. While the agent holds the
 * conversation its words go to the guest, also while the case waits in Needs
 * you; once a colleague holds it they become drafts, and actions that change
 * work are only suggested. Decided on the case as it is now, not as the model saw it.
 */
export async function apply(ctx: Ctx, decision: AgentDecision) {
  const { wake, calls } = decision
  const { tx } = ctx
  if (wake.trigger.kind === 'guest_message' && wake.reservationId) await lockReservation(tx, wake.reservationId, ctx.stamp)
  // Any other wake about a guest's conversation (a job moved on, a timer): after its newest row too, as it is now.
  else if (wake.reservationId) ctx.stamp.after?.(await newestRowOf(tx, wake.reservationId))
  if (wake.lockId) {
    // One job per lock, however often and however fast the lock reports.
    await tx`select pg_advisory_xact_lock(hashtext(${'lock-job:' + wake.lockId}))`
    const open = await openLockJob(tx, wake.lockId)
    if (open) {
      await insertEvent(tx, { jobId: open, kind: 'device_reported', actor: { kind: 'system' }, visibility: 'internal', summary: 'The lock reported again' }, ctx.stamp())
      ctx.out.changedJob(open)
      return
    }
  }
  const kase = await currentCase(tx, wake, true)
  if (wake.caseId && !kase) return // resolved while the agent was thinking
  if (kase && wake.guestMessageId) {
    await tx`update messages set case_id = ${kase.id} where id = ${wake.guestMessageId} and case_id is null`
  }
  const session: AgentSession = {
    trigger: wake.trigger,
    mode: modeOf(kase),
    waitsForPerson: kase?.status === 'needs_you' && !kase.taken_over_by_id,
    stay: wake.reservationId ? await loadStay(tx, wake.reservationId) : null,
    kase,
    guestMessageId: wake.guestMessageId ?? null,
    partnerIds: decision.partnerIds,
    lockId: wake.lockId ?? null,
    now: new Date(ctx.event.at),
    // Read again here: a colleague may have paused the agent or switched a tool while the model thought.
    controls: await loadControls(tx, kase?.id ?? null, { beforeActing: true }),
  }
  const toolCtx: ToolCtx = { ...ctx, session }

  const off = decision.off ?? whyOff(session.controls, wakingOf(wake))
  if (off) {
    await whenOff(toolCtx, off)
  } else if (wake.run) {
    await applyRun(toolCtx, { wake: { ...wake, run: wake.run }, calls, timedOut: decision.timedOut, fetched: decision.fetched, tools: decision.tools ?? [] })
  } else {
    // A guest without a case gets one opened properly first, also when the model skipped openCase.
    const proposed: Planned[] = calls.map((call, i) => ({ call, fetched: decision.fetched?.[i] }))
    const planned =
      !kase && wake.trigger.kind === 'guest_message' ? await withCaseOpening(tx, proposed, wake.trigger.text, CORE_TOOL_NAMES) : proposed
    await runCalls(toolCtx, planned.map((p) => p.call), decision.tools ?? ctx.agent.tools, planned.map((p) => p.fetched))
  }
  if (!off && session.kase && calls.length > 0 && decision.citations?.length) {
    const shown = decision.citations.slice(0, 3).map((c) => c.title).join(', ')
    const extra = decision.citations.length > 3 ? ` +${decision.citations.length - 3}` : ''
    const topic = decision.knowledgeTopic ? ` (${decision.knowledgeTopic})` : ''
    await insertEvent(
      tx,
      {
        caseId: session.kase.id,
        kind: 'knowledge_used',
        actor: AGENT,
        visibility: 'internal',
        summary: `Checked Playbook Brain${topic}: ${shown}${extra}`,
        data: { topic: decision.knowledgeTopic ?? null, sources: decision.citations },
      },
      ctx.stamp(),
    )
    ctx.out.changedCase(session.kase.id)
  }
  if (wake.signInTrouble) {
    const flagged = await ensureCase(toolCtx)
    if (flagged) {
      const { summary, why, data } = wake.signInTrouble
      await insertEvent(tx, { caseId: flagged.id, kind: 'sign_in_trouble', actor: { kind: 'system' }, visibility: 'internal', summary, why, data }, ctx.stamp())
      ctx.out.changedCase(flagged.id)
    }
  }
  if (session.kase) await refreshCase(ctx, session.kase.id)
}
