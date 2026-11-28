// What Live assist's copilot panel shows for a call, read in one go: the
// agent's draft (Say next), the playbook steps with the one the call is at,
// the jobs the agent proposed (ready to open), what it looked up, and its tags.
import type { JobDraft } from '../../../domain/events/index.ts'
import { CLOSED_STATUSES } from '../../../domain/jobs/index.ts'
import { onCallOf, type Member } from '../../dispatch/index.ts'
import type { Tx } from '../../postgres/index.ts'
import type { CallRow } from './calls.ts'

export type PlaybookStep = { n: number; text: string }

/** The steps the colleague follows: a running workflow's, or else the steps of the rule the case follows. */
export type Playbook = { source: 'workflow' | 'rule'; title: string; steps: PlaybookStep[]; current: number | null }

export type Proposal = {
  /** The suggestion's event id. */
  id: string
  title: string
  /** The team it is handed to, as people.name holds it. */
  team: string
  urgency: string
  scope: string
  /** Ready to send as job.opened. */
  job: JobDraft
  caseIds: string[]
  /** A job with this title serves the case already. */
  opened: boolean
}

export type Assist = {
  sayNext: { draftId: string; text: string } | null
  playbook: Playbook | null
  proposals: Proposal[]
  lookedUp: { label: string; value: string }[]
  tags: string[]
}

/**
 * A rule's "agent does" as steps: each numbered line is a step; a line
 * without a number goes with the step before it (or is a step of its own when first).
 */
export function ruleSteps(agentDoes: string): PlaybookStep[] {
  const steps: string[] = []
  for (const raw of agentDoes.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const numbered = line.match(/^\d+[.)]\s*(.+)$/)
    if (numbered || steps.length === 0) steps.push(numbered ? numbered[1] : line)
    else steps[steps.length - 1] = `${steps[steps.length - 1]} ${line}`
  }
  return steps.map((text, i) => ({ n: i + 1, text }))
}

type GraphStep = { id: string; title: string; next?: Record<string, string> }

/** A workflow's steps in the order a run meets them: from the start, along the first outcome, then the rest. */
export function workflowSteps(graph: { start: string | null; steps: GraphStep[] }): GraphStep[] {
  const byId = new Map(graph.steps.map((s) => [s.id, s]))
  const order: GraphStep[] = []
  const visit = (id: string | null | undefined) => {
    const step = id ? byId.get(id) : undefined
    if (!step || order.includes(step)) return
    order.push(step)
    for (const target of Object.values(step.next ?? {})) visit(target)
  }
  visit(graph.start)
  return [...order, ...graph.steps.filter((s) => !order.includes(s))]
}

/**
 * Where the playbook steps come from. A running workflow (package 12's runs)
 * wins, with the step it is on; until then, the case's rule, with the step the
 * copilot last said the call is at.
 */
async function playbookOf(tx: Tx, caseId: string, copilotStep: number | null): Promise<Playbook | null> {
  const [run] = await tx<{ name: string; graph: { start: string | null; steps: GraphStep[] }; current: string | null }[]>`
    select w.name, v.graph, r.current_step_id as current from workflow_runs r
    join workflows w on w.id = r.workflow_id join workflow_versions v on v.id = r.version_id
    where r.case_id = ${caseId} and r.status = 'running' limit 1`
  if (run) {
    const steps = workflowSteps(run.graph)
    const at = steps.findIndex((s) => s.id === run.current)
    return { source: 'workflow', title: run.name, steps: steps.map((s, i) => ({ n: i + 1, text: s.title })), current: at >= 0 ? at + 1 : null }
  }
  const [rule] = await tx<{ title: string; agent_does: string }[]>`
    select r.title, r.agent_does from cases c join rules r on r.id = c.rule_id where c.id = ${caseId}`
  if (!rule) return null
  const steps = ruleSteps(rule.agent_does)
  return { source: 'rule', title: rule.title, steps, current: copilotStep && copilotStep <= steps.length ? copilotStep : null }
}

const berlin = (d: Date) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d)
const day = (d: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`))

/** Facts from Arbio's data the colleague may need on the call. */
async function lookedUp(tx: Tx, call: CallRow, since: Date): Promise<Assist['lookedUp']> {
  const out: Assist['lookedUp'] = []
  const [unit] = await tx<{ boiler: string | null; heating: string | null; unit_id: string; city: string | null }[]>`
    select u.doc -> 'profile' -> 'technical' ->> 'boiler' as boiler, u.doc -> 'profile' -> 'technical' ->> 'heating' as heating,
           u.resource_id as unit_id,
           (select c.id_reference from properties c where c.pms_id = split_part(u.parent_pms_id, '.', 1)) as city
    from reservations r join units u on u.resource_id = r.unit_resource_id where r.resource_id = ${call.reservation_resource_id}`
  if (unit?.boiler || unit?.heating) out.push({ label: 'Heating', value: (unit.boiler ?? unit.heating)! })

  if (unit) {
    const [repair] = await tx<{ name: string; finished: string | null; scheduled: string | null; notes: string | null }[]>`
      select doc ->> 'name' as name, doc ->> 'finishedAt' as finished, scheduled_date::text as scheduled, doc ->> 'notes' as notes
      from cleaning_and_repairs where unit_resource_id = ${unit.unit_id} and department = 'maintenance' and status = 'finished'
      order by scheduled_date desc nulls last limit 1`
    if (repair?.scheduled) out.push({ label: 'Last repair', value: `${day(repair.scheduled)}: ${repair.name}${repair.notes ? `. ${repair.notes.split('.')[0]}.` : ''}` })
  }

  const jobs = await tx<{ title: string; status: string; booked_for: Date | null; company: string | null }[]>`
    select j.title, j.status::text, j.booked_for, p.name as company
    from case_jobs cj join jobs j on j.id = cj.job_id left join people p on p.id = j.dispatched_to_id
    where cj.case_id = ${call.case_id} and j.status::text <> all(${[...CLOSED_STATUSES]}) and j.dispatched_to_id is not null order by j.created_at`
  for (const job of jobs) {
    out.push({ label: 'Technician', value: `${job.company}: ${job.booked_for ? `booked for ${berlin(job.booked_for)}` : 'not booked yet'}` })
  }

  const team = unit?.city === 'VIE' ? 'property_management_at' : 'property_management_de'
  const members = await tx<Member[]>`
    select id, name, coalesce(doc ->> 'description', '') as description,
           coalesce(doc -> 'attributes' ->> 'availability', '') as availability,
           coalesce(doc -> 'contacts', '[]'::jsonb) as contacts
    from people where parent_id = (select id from people where type = 'Team' and name = ${team}) and type = 'Employee' and status = 'active'
    order by name`
  const onCall = onCallOf(members)
  if (onCall) out.push({ label: 'On call', value: `${onCall.name}, Property Management` })

  // The agent's limit comes from the workflow that runs the case's rule; above it, colleagues decide.
  const [limit] = await tx<{ max: number | null }[]>`
    select (v.limits ->> 'maxCompensationEur')::numeric as max from cases c
    join workflows w on w.rule_id = c.rule_id join workflow_versions v on v.id = w.live_version_id
    where c.id = ${call.case_id}`
  out.push({
    label: 'Compensation',
    value: `Agent: ${limit?.max ? `up to €${limit.max}` : 'none'} · you: within Guest Communication's limits, Guest Experience approves above them`,
  })

  const web = await tx<{ summary: string }[]>`
    select summary from events where case_id = ${call.case_id} and kind = 'web_lookup' and occurred_at >= ${since} order by occurred_at desc limit 2`
  for (const w of web) out.push({ label: 'Web', value: w.summary })
  return out
}

/** Everything the copilot panel shows for a call. */
export async function assistFor(tx: Tx, call: CallRow): Promise<Assist> {
  const since = call.rang_at
  const [draft] = await tx<{ id: string; body: string }[]>`
    select id::text, body from messages where case_id = ${call.case_id} and author_kind = 'agent' and draft_status = 'open'
    order by created_at desc limit 1`
  const [noted] = await tx<{ data: { tags?: string[]; step?: number } }[]>`
    select data from events where case_id = ${call.case_id} and kind = 'copilot_noted' and occurred_at >= ${since}
    order by occurred_at desc, id desc limit 1`
  const suggested = await tx<{ id: string; data: { job?: JobDraft; caseIds?: string[] } }[]>`
    select id::text, data from events
    where case_id = ${call.case_id} and kind = 'agent_suggested' and data ->> 'call' = 'openJob' and data ? 'job' and occurred_at >= ${since}
    order by occurred_at, id`
  const titles = new Set(
    (await tx<{ title: string }[]>`select j.title from case_jobs cj join jobs j on j.id = cj.job_id where cj.case_id = ${call.case_id}`).map((j) => j.title),
  )
  const teams = new Map(
    (await tx<{ id: string; name: string }[]>`select id, name from people where type = 'Team'`).map((t) => [t.id, t.name]),
  )
  // The same job proposed on several turns is one proposal: the latest.
  const byTitle = new Map<string, Proposal>()
  for (const s of suggested) {
    const job = s.data.job!
    byTitle.set(job.title, {
      id: s.id,
      title: job.title,
      team: teams.get(job.handedToId) ?? job.handedToId,
      urgency: job.urgency,
      scope: job.target.scope,
      job,
      caseIds: s.data.caseIds ?? [call.case_id],
      opened: titles.has(job.title),
    })
  }
  return {
    sayNext: draft ? { draftId: draft.id, text: draft.body } : null,
    playbook: await playbookOf(tx, call.case_id, noted?.data.step ?? null),
    proposals: [...byTitle.values()],
    lookedUp: await lookedUp(tx, call, since),
    tags: noted?.data.tags ?? [],
  }
}
