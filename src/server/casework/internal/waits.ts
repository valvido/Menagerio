// What the agent waits for (package 17): after it opened the door or gave the
// backup key, the guest saying they are inside. The door tools write the wait
// as an agent_waiting event with the time it runs out and who takes over then
// (the night phone). When it runs out with no word from the guest, timers send
// time.passed for the case and the case goes to a person.
import type { Tx } from '../../postgres/index.ts'
import { AGENT, type Ctx, type EventOf } from './context.ts'
import { insertEvent, lockCase } from './store.ts'

type Wait = { id: string; caseId: string; escalateTo: { personId: string; name: string; sms: string | null } | null }

/**
 * The cases whose agent wait ran out at `now`: the latest wait of a case the
 * agent still holds (not resolved, not in Needs you, nobody took over), with
 * no guest message, confirmation or escalation since it began.
 */
export async function runOutWaits(tx: Tx, now: Date, caseId?: string): Promise<Wait[]> {
  const rows = await tx<{ id: string; case_id: string; escalate_to: Wait['escalateTo'] }[]>`
    select w.id::text, c.id as case_id, w.data -> 'escalateTo' as escalate_to
    from cases c
    join lateral (
      select e.id, e.data, e.occurred_at from events e
      where e.case_id = c.id and e.kind = 'agent_waiting' order by e.occurred_at desc, e.id desc limit 1
    ) w on true
    -- A workflow's wait has its own timer (the run's waiting_until).
    where w.data ->> 'for' = 'guest_inside'
      and c.status not in ('resolved', 'needs_you') and c.taken_over_by_id is null
      and (${caseId ?? null}::text is null or c.id = ${caseId ?? null})
      and (w.data ->> 'escalateAt')::timestamptz <= ${now}
      and not exists (select 1 from events x where x.case_id = c.id and x.kind in ('wait_escalated', 'guest_confirmed') and x.occurred_at >= w.occurred_at)
      and not exists (select 1 from messages m where m.reservation_resource_id = c.reservation_resource_id and m.author_kind = 'guest' and m.created_at > w.occurred_at)
    order by c.id`
  return rows.map((r) => ({ id: r.id, caseId: r.case_id, escalateTo: r.escalate_to && typeof r.escalate_to === 'object' ? r.escalate_to : null }))
}

/**
 * The guest did not say they are inside in time: the case goes to a person
 * (Needs you), and the night phone gets an SMS. Answers false when the case has
 * no wait that ran out (the guest answered, or a colleague took over meanwhile).
 */
export async function escalateWait(ctx: Ctx<EventOf<'time.passed'>>, caseId: string): Promise<boolean> {
  const { tx } = ctx
  const kase = await lockCase(tx, caseId, ctx.stamp)
  if (!kase) return false
  const [wait] = await runOutWaits(tx, new Date(ctx.event.at), caseId)
  if (!wait) return false
  const who = wait.escalateTo?.name ?? 'Guest Communication'
  const note = `The guest has not said they are inside since the agent opened the door or gave the backup key. Call the guest to check they got in.`
  await tx`
    update cases set status = 'needs_you', needs_you_reason = 'rule', handover_note = ${note}, resolved_at = null
    where id = ${caseId}`
  await insertEvent(
    tx,
    { caseId, kind: 'wait_escalated', actor: AGENT, visibility: 'internal', summary: `No “I’m in” from the guest in time: handed to ${wait.escalateTo ? `the night phone (${who})` : who}`, data: { waitEventId: wait.id, escalateTo: wait.escalateTo } },
    ctx.stamp(),
  )
  await insertEvent(tx, { caseId, kind: 'needs_you', actor: AGENT, visibility: 'internal', summary: 'Handed to a person', why: note, data: { reason: 'rule' } }, ctx.stamp())
  if (wait.escalateTo?.sms) {
    await tx`
      insert into notifications (channel, to_address, to_person_id, case_id, body, dedupe_key)
      values ('sms', ${wait.escalateTo.sms}, ${wait.escalateTo.personId}, ${caseId},
              ${`Case ${caseId}: the guest has not confirmed being inside after the door was opened. Please call them.`}, ${`case:${caseId}:inside_wait:${wait.id}`})
      on conflict (dedupe_key) do nothing`
  }
  ctx.out.changedCase(caseId)
  ctx.out.handedToPerson.push({ caseId, reason: 'rule' })
  return true
}
