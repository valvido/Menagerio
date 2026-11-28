// No workflow fit a case: once it is resolved, the agent drafts one from what
// it did (the jobs it opened, the doors it tried, whether it handed the case
// to a person), so next time the case runs as a workflow. The draft waits for
// an admin's approval on the Playbook screen. The steps come from what the
// timeline recorded, so the draft is the same whichever model worked the case.
import { DEFAULT_LIMITS, emptyWorkflow, toVersionColumns, validate, type Step, type Workflow } from '../../../domain/workflows/index.ts'
import type { Tx } from '../../postgres/index.ts'
import { AGENT, type Ctx } from './context.ts'
import { insertEvent } from './store.ts'

type Action =
  | { at: Date; kind: 'job'; job: { kind: string; title: string; scope: string; urgency: string; team: string } }
  | { at: Date; kind: 'unlock'; door: string }
  | { at: Date; kind: 'backup_key' }
  | { at: Date; kind: 'hand_over' }

const TEAM_OF = (name: string) => (/clean|sauber/i.test(name) ? 'cleaning_partner' : /guest experience/i.test(name) ? 'guest_experience' : 'property_management')
const SCOPE_OF: Record<string, string> = { reservation: 'reservation', unit: 'unit', multi_unit: 'building' }

/** What the agent did on the case, oldest first. */
async function actionsOf(tx: Tx, caseId: string): Promise<Action[]> {
  const jobs = await tx<{ at: Date; kind: string; title: string; scope: string; urgency: string; team: string }[]>`
    select j.created_at as at, j.kind::text, j.title, j.scope::text, j.urgency::text, t.name as team
    from case_jobs cj join jobs j on j.id = cj.job_id join people t on t.id = j.handed_to_id
    where cj.case_id = ${caseId}
      and exists (select 1 from events e where e.job_id = j.id and e.kind = 'job_opened' and e.actor_kind = 'agent'
                  and not (e.data ? 'lockId') and not (e.data ? 'backupKeyFor'))
    order by j.created_at`
  const events = await tx<{ at: Date; kind: string; door: string | null }[]>`
    select occurred_at as at, kind, data ->> 'door' as door from events
    where case_id = ${caseId} and visibility = 'internal' and actor_kind = 'agent' and kind in ('door_unlock', 'backup_key_given', 'needs_you')
    order by occurred_at, id`
  const actions: Action[] = jobs.map((j) => ({ at: j.at, kind: 'job', job: { ...j, team: TEAM_OF(j.team), scope: SCOPE_OF[j.scope] ?? 'unit' } }))
  for (const e of events) {
    if (e.kind === 'door_unlock' && e.door && !actions.some((a) => a.kind === 'unlock')) actions.push({ at: e.at, kind: 'unlock', door: e.door })
    if (e.kind === 'backup_key_given' && !actions.some((a) => a.kind === 'backup_key')) actions.push({ at: e.at, kind: 'backup_key' })
    if (e.kind === 'needs_you' && !actions.some((a) => a.kind === 'hand_over')) actions.push({ at: e.at, kind: 'hand_over' })
  }
  return actions.sort((a, b) => a.at.getTime() - b.at.getTime())
}

/**
 * The workflow the actions make: each action a step, in order, each worked
 * edge to the next; what can fail goes to a person. It ends with a person
 * when the agent handed the case over, otherwise by waiting for the guest to
 * confirm and resolving. Null when the agent did nothing a workflow could repeat.
 */
export function workflowFrom(input: { title: string; guestTitle: string; firstMessage: string; actions: Action[] }): Workflow | null {
  const acting = input.actions.filter((a) => a.kind !== 'hand_over')
  if (!acting.length) return null
  const handedOver = input.actions.some((a) => a.kind === 'hand_over')
  const steps: Step[] = acting.map((a, i): Step => {
    const id = `step_${i + 1}`
    switch (a.kind) {
      case 'job':
        return {
          id,
          type: 'open_job',
          title: a.job.title.slice(0, 120),
          fields: { kind: a.job.kind, team: a.job.team, urgency: a.job.urgency, scope: a.job.scope, title: a.job.title } as never,
          next: {},
        }
      case 'unlock':
        return { id, type: 'unlock_door', title: 'Unlock the door', fields: { door: a.door } as never, next: {} }
      case 'backup_key':
        return { id, type: 'give_key_box_code', title: 'Give the key box code', fields: {}, next: {} }
      default:
        throw new Error('unreachable')
    }
  })
  const handOver: Step = { id: 'hand_over', type: 'hand_to_person', title: 'Hand to a person', fields: { reason: 'rule', note: 'what was tried and what is open' }, next: {} }
  const tail: Step[] = handedOver
    ? [handOver]
    : [
        { id: 'confirmed', type: 'wait', title: 'Guest confirms it is fixed', fields: { for: 'guest.said', what: 'the guest says it works again', minutes: 24 * 60 }, next: { worked: 'resolve', timed_out: 'hand_over' } },
        { id: 'resolve', type: 'resolve_case', title: 'Resolve the case', fields: {}, next: {} },
        handOver,
      ]
  const all = [...steps, ...tail]
  steps.forEach((step, i) => {
    step.next.worked = all[i + 1].id
    if (step.type === 'unlock_door') step.next.failed = steps[i + 1]?.type === 'give_key_box_code' ? steps[i + 1].id : 'hand_over'
    if (step.type === 'give_key_box_code') step.next.failed = 'hand_over'
  })
  const workflow: Workflow = {
    ...emptyWorkflow({ event: 'guest.said', topic: input.guestTitle.toLowerCase().slice(0, 80), condition: `Like case "${input.title}": the guest wrote "${input.firstMessage.slice(0, 300)}"` }),
    limits: { ...DEFAULT_LIMITS },
    start: all[0].id,
    steps: all,
  }
  return validate(workflow).length ? null : workflow
}

/**
 * Drafts a workflow from a resolved case that followed none, once per case:
 * a new workflow, off until approved, with one version waiting for approval.
 */
export async function draftFromCase(ctx: Ctx, caseId: string) {
  const { tx } = ctx
  if ((await tx`select 1 from workflow_runs where case_id = ${caseId} limit 1`).length) return
  if ((await tx`select 1 from workflow_versions where drafted_from_case_id = ${caseId} limit 1`).length) return
  const [kase] = await tx<{ title: string; guest_title: string; first: string | null }[]>`
    select c.title, c.guest_title,
           (select m.body from messages m where m.case_id = c.id and m.author_kind = 'guest' order by m.created_at limit 1) as first
    from cases c where c.id = ${caseId}`
  if (!kase) return
  const workflow = workflowFrom({ title: kase.title, guestTitle: kase.guest_title, firstMessage: kase.first ?? kase.title, actions: await actionsOf(tx, caseId) })
  if (!workflow) return
  const columns = toVersionColumns(workflow)
  const name = `${kase.title}`.slice(0, 120)
  const [row] = await tx<{ id: string }[]>`insert into workflows (name) values (${name}) returning id::text`
  await tx`
    insert into workflow_versions (workflow_id, number, status, source, drafted_from_case_id, trigger, graph, level, time_budget_seconds, limits, note)
    values (${row.id}, 1, 'waiting_for_approval', 'drafted_by_agent', ${caseId}, ${tx.json(columns.trigger as never)}, ${tx.json(columns.graph as never)},
            ${columns.level}, ${columns.time_budget_seconds}, ${tx.json(columns.limits as never)}, ${`Drafted by the agent from ${caseId}`})`
  await insertEvent(
    tx,
    { caseId, kind: 'workflow_drafted', actor: AGENT, visibility: 'internal', summary: `Drafted a workflow from this case: "${name}", waiting for approval`, data: { workflowId: row.id } },
    ctx.stamp(),
  )
}
