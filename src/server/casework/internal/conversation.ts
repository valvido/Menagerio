// The conversation between the guest, the agent and Guest Communication:
// guest messages, takeovers, hand-backs, agent drafts and closing a case.
import { berlinDate } from '../../clock/index.ts'
import { actorRow, AGENT, type Ctx, type EventOf } from './context.ts'
import { refuse } from './outcome.ts'
import {
  firstName,
  insertCase,
  insertEvent,
  insertMessage,
  isCurrentReservation,
  lockCase,
  lockOpenCase,
  lockReservation,
  type CaseRow,
} from './store.ts'

/** The agent's answer to a guest message, while it holds the conversation. Replaced by the model. */
export type Answer = (ctx: Ctx<EventOf<'guest.said'>>, kase: CaseRow, isNewCase: boolean) => Promise<void>

/** A guest wrote: the message joins their open case, or opens one, and the agent answers while it holds the conversation. */
export async function guestSaid(ctx: Ctx<EventOf<'guest.said'>>, answer: Answer) {
  const { tx, event, out, stamp } = ctx
  const reservationId = event.reservationId
  if (!(await isCurrentReservation(tx, reservationId, berlinDate(new Date(event.at))))) {
    refuse('not_allowed', 'this stay is over')
  }
  await lockReservation(tx, reservationId)

  let kase = await lockOpenCase(tx, reservationId)
  const isNewCase = !kase
  if (!kase) {
    const id = await insertCase(tx, { reservationId, title: shorten(event.text), guestTitle: 'Your request', urgency: 'medium' }, stamp())
    await insertEvent(tx, { caseId: id, kind: 'case_opened', actor: AGENT, visibility: 'guest', guestLine: 'We got your request.' }, stamp())
    kase = { id, reservation_resource_id: reservationId, status: 'in_progress', taken_over_by_id: null, needs_you_reason: null, handover_note: null }
  }
  out.changedCase(kase.id)

  await insertMessage(
    tx,
    { reservationId, caseId: kase.id, author: { kind: 'guest' }, channel: event.channel, visibility: 'guest', body: event.text },
    stamp(),
  )
  if (kase.status === 'waiting_on_guest') {
    await tx`update cases set status = 'in_progress' where id = ${kase.id}`
    kase = { ...kase, status: 'in_progress' }
  }
  await answer(ctx, kase, isNewCase)
}

/** The case an event names, locked; refused when it does not exist or, unless allowed, is resolved. */
async function openCase(ctx: Ctx<{ caseId: string } & EventOf<'staff.said' | 'staff.tookOver' | 'staff.handedBack' | 'draft.sent' | 'draft.dismissed' | 'staff.resolved'>>) {
  const kase = await lockCase(ctx.tx, ctx.event.caseId)
  if (!kase) return refuse('not_found', `no case ${ctx.event.caseId}`)
  if (kase.status === 'resolved') return refuse('conflict', 'the case is resolved')
  ctx.out.changedCase(kase.id)
  return kase
}

const colleagueOf = (ctx: Ctx) => {
  const actor = ctx.event.actor
  if (actor.kind !== 'colleague') return refuse('not_allowed', 'only a colleague can do this')
  return actor
}

/** The colleague holds the conversation from now on; Needs you is cleared. A no-op if they already hold it. */
async function takeOver(ctx: Ctx, kase: CaseRow): Promise<CaseRow> {
  const colleague = colleagueOf(ctx)
  if (kase.taken_over_by_id === colleague.personId) return kase
  const at = ctx.stamp()
  await ctx.tx`
    update cases set taken_over_by_id = ${colleague.personId}, taken_over_at = ${at},
      status = case when status = 'needs_you' then 'in_progress'::case_status else status end,
      needs_you_reason = null
    where id = ${kase.id}`
  const name = (await firstName(ctx.tx, colleague.personId)) ?? 'A colleague'
  await insertEvent(
    ctx.tx,
    {
      caseId: kase.id,
      kind: 'taken_over',
      actor: actorRow(ctx.event.actor),
      visibility: 'internal',
      summary: kase.taken_over_by_id ? `${name} took over from a colleague` : `${name} took over from the agent`,
      data: kase.taken_over_by_id ? { from: kase.taken_over_by_id } : {},
    },
    at,
  )
  return { ...kase, taken_over_by_id: colleague.personId, status: kase.status === 'needs_you' ? 'in_progress' : kase.status, needs_you_reason: null }
}

export async function staffTookOver(ctx: Ctx<EventOf<'staff.tookOver'>>) {
  await takeOver(ctx, await openCase(ctx))
}

export async function staffHandedBack(ctx: Ctx<EventOf<'staff.handedBack'>>) {
  const kase = await openCase(ctx)
  if (!kase.taken_over_by_id) refuse('conflict', 'the agent already holds the conversation')
  const at = ctx.stamp()
  await ctx.tx`update cases set taken_over_by_id = null, taken_over_at = null where id = ${kase.id}`
  const name = (await firstName(ctx.tx, colleagueOf(ctx).personId)) ?? 'A colleague'
  await insertEvent(
    ctx.tx,
    { caseId: kase.id, kind: 'handed_back', actor: actorRow(ctx.event.actor), visibility: 'internal', summary: `${name} handed the conversation back to the agent` },
    at,
  )
}

/** A colleague writes to the guest; writing takes the conversation over from the agent. */
export async function staffSaid(ctx: Ctx<EventOf<'staff.said'>>) {
  const kase = await takeOver(ctx, await openCase(ctx))
  await colleagueMessage(ctx, kase, ctx.event.text, null)
}

async function colleagueMessage(ctx: Ctx, kase: CaseRow, body: string, draftId: string | null) {
  const colleague = colleagueOf(ctx)
  await insertMessage(
    ctx.tx,
    {
      reservationId: kase.reservation_resource_id,
      caseId: kase.id,
      author: { kind: 'colleague', personId: colleague.personId },
      authorName: await firstName(ctx.tx, colleague.personId),
      visibility: 'guest',
      body,
      draftId,
    },
    ctx.stamp(),
  )
}

/** The open agent draft an event names, locked; refused when it is not this case's or no longer open. */
async function openDraft(ctx: Ctx<EventOf<'draft.sent' | 'draft.dismissed'>>, kase: CaseRow) {
  const [draft] = await ctx.tx<{ body: string; draft_status: string }[]>`
    select body, draft_status from messages
    where id = ${ctx.event.draftId} and case_id = ${kase.id} and draft_status is not null
    for update`
  if (!draft) return refuse('not_found', `no agent draft ${ctx.event.draftId} on ${kase.id}`)
  if (draft.draft_status !== 'open') return refuse('conflict', `the draft was already ${draft.draft_status}`)
  return draft
}

/** A colleague sends an agent draft, maybe edited. The draft and what was really sent both stay on record. */
export async function draftSent(ctx: Ctx<EventOf<'draft.sent'>>) {
  let kase = await openCase(ctx)
  const draft = await openDraft(ctx, kase)
  kase = await takeOver(ctx, kase)
  const edited = ctx.event.edited !== undefined && ctx.event.edited !== draft.body
  await colleagueMessage(ctx, kase, ctx.event.edited ?? draft.body, ctx.event.draftId)
  await ctx.tx`update messages set draft_status = 'sent' where id = ${ctx.event.draftId}`
  await insertEvent(
    ctx.tx,
    { caseId: kase.id, kind: 'draft_sent', actor: actorRow(ctx.event.actor), visibility: 'internal', summary: edited ? 'Agent draft sent, edited' : 'Agent draft sent', data: { draftId: ctx.event.draftId, edited } },
    ctx.stamp(),
  )
}

export async function draftDismissed(ctx: Ctx<EventOf<'draft.dismissed'>>) {
  const kase = await openCase(ctx)
  await openDraft(ctx, kase)
  await ctx.tx`update messages set draft_status = 'dismissed' where id = ${ctx.event.draftId}`
  await insertEvent(
    ctx.tx,
    { caseId: kase.id, kind: 'draft_dismissed', actor: actorRow(ctx.event.actor), visibility: 'internal', summary: 'Agent draft dismissed', data: { draftId: ctx.event.draftId } },
    ctx.stamp(),
  )
}

/** A colleague closes a case without the guest's confirmation, with the reason (decision D3). */
export async function staffResolved(ctx: Ctx<EventOf<'staff.resolved'>>) {
  const kase = await openCase(ctx)
  const at = ctx.stamp()
  await ctx.tx`
    update cases set status = 'resolved', resolved_at = ${at}, needs_you_reason = null
    where id = ${kase.id}`
  await insertEvent(
    ctx.tx,
    { caseId: kase.id, kind: 'case_resolved', actor: actorRow(ctx.event.actor), visibility: 'internal', summary: 'Closed without the guest confirming', why: ctx.event.reason },
    at,
  )
  await insertEvent(ctx.tx, { caseId: kase.id, kind: 'case_resolved', actor: { kind: 'system' }, visibility: 'guest', guestLine: 'Your request is closed.' }, ctx.stamp())
}

/** A case title from the guest's first words. */
export function shorten(text: string, max = 80): string {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length <= max ? line : `${line.slice(0, max - 1).trimEnd()}…`
}
