// Cases as the night sees them: title, place, status, the latest thing that
// happened, and their jobs with who has each.
import type { NightCase } from '../../../domain/night/index.ts'
import { teamLabel } from '../../../domain/teams/index.ts'
import type { Tx } from '../../postgres/index.ts'

/** Timeline rows that say nothing a colleague needs in a handover line. */
const QUIET = ['agent_suggested', 'agent_tool_refused', 'copilot_noted', 'web_lookup', 'shift_handed_over', 'shift_handover_confirmed', 'colleague_called']

/**
 * The cases the night worked on: every case with something on its timeline
 * since `since`, or (openOnly) every case not resolved. Most urgent first.
 */
export async function nightCases(tx: Tx, which: { since: Date } | { openOnly: true }): Promise<NightCase[]> {
  const since = 'since' in which ? which.since : null
  const cases = await tx<{ id: string; title: string; place: string | null; status: NightCase['status'] }[]>`
    select c.id, c.title, u.name as place, c.status::text
    from cases c
    left join reservations r on r.resource_id = c.reservation_resource_id
    left join units u on u.resource_id = r.unit_resource_id
    where ${since === null ? tx`c.status <> 'resolved'` : tx`exists (select 1 from events e where e.case_id = c.id and e.occurred_at >= ${since})`}
    order by case c.urgency when 'urgent' then 0 when 'high' then 1 when 'medium' then 2 else 3 end, c.updated_at desc`
  if (cases.length === 0) return []
  const ids = cases.map((c) => c.id)
  const jobs = await tx<{ case_id: string; title: string; status: string; urgency: NightCase['jobs'][number]['urgency']; due_at: Date; holder: string | null; team: string }[]>`
    select cj.case_id, j.title, j.status::text, j.urgency::text, j.due_at, h.name as holder, t.name as team
    from case_jobs cj join jobs j on j.id = cj.job_id
    left join people h on h.id = j.held_by_id join people t on t.id = j.handed_to_id
    where cj.case_id = any(${ids}) order by j.created_at`
  const notes = await tx<{ case_id: string; summary: string }[]>`
    select distinct on (case_id) case_id, summary from events
    where case_id = any(${ids}) and visibility = 'internal' and kind <> all(${QUIET})
    order by case_id, occurred_at desc, id desc`
  const noteOf = new Map(notes.map((n) => [n.case_id, n.summary]))
  return cases.map((c) => ({
    id: c.id,
    title: c.title,
    place: c.place,
    status: c.status,
    lastNote: noteOf.get(c.id) ?? null,
    jobs: jobs
      .filter((j) => j.case_id === c.id)
      .map((j) => ({ title: j.title, status: j.status, urgency: j.urgency, dueAt: j.due_at, owner: j.holder ?? teamLabel(j.team) })),
  }))
}
