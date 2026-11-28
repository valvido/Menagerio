// What the night colleague's call screen shows, read in one go: who calls,
// what the locks did before the call, what the agent warns about, the steps
// to do now, and the other cases open tonight.
import {
  afterSteps,
  batteryWarning,
  berlinTime,
  guestPhoneWarning,
  onCallNote,
  stepsNow,
  tonightMark,
  type NightStep,
  type Warning,
} from '../../../domain/night/index.ts'
import { berlinDate } from '../../../domain/time/index.ts'
import { workflowSteps } from '../../calls/index.ts'
import { teamFor } from '../../casework/index.ts'
import { loadStayDoors, onCallColleague, type DoorName, type StayDoors } from '../../doors/index.ts'
import type { Tx } from '../../postgres/index.ts'
import { nightCases } from './cases.ts'

export type Happened = { at: string; text: string; ok: boolean }

export type NightBrief = {
  call: { id: string; status: 'ringing' | 'live' | 'ended'; colleagueId: string | null; rangAt: string; answeredAt: string | null }
  caseId: string
  caller: { name: string; unitName: string; language: string }
  happened: Happened[]
  warnings: Warning[]
  steps: NightStep[]
  /** The workflow the case follows (package 12's runtime), with the step it is on; null when it follows none. */
  workflow: { name: string; step: string | null; n: number | null; of: number } | null
  after: string | null
  alsoOpen: { caseId: string; title: string; mark: 'contained' | 'watch' }[]
}

const DOOR: Record<DoorName, string> = { gate: 'Courtyard gate', house_door: 'House door', apartment_door: 'Apartment lock' }

/** "Courtyard gate opened · 23:41", from a lock's report. */
function happenedLine(door: string, report: string, at: Date): Happened | null {
  const time = berlinTime(at)
  switch (report) {
    case 'code_used':
      return { at: at.toISOString(), text: `${door} opened · ${time}`, ok: true }
    case 'opened_remotely':
      return { at: at.toISOString(), text: `${door} opened remotely · ${time}`, ok: true }
    case 'unreachable':
    case 'remote_failed':
      return { at: at.toISOString(), text: `${door} not reachable · ${time}`, ok: false }
    default:
      return null
  }
}

/**
 * What the stay's locks did from the day of arrival until now. From the lock
 * log when it exists (package 17); otherwise from what the locks last
 * reported (a pin pad's last code) and the reports on the battery job's timeline.
 */
async function whatHappened(tx: Tx, stay: StayDoors, now: Date): Promise<Happened[]> {
  const doorOf = new Map(stay.doors.filter((d) => d.lockId).map((d) => [d.lockId!, DOOR[d.door]]))
  const lockIds = [...doorOf.keys()]
  const since = new Date(stay.arrivalAt.getTime() - 12 * 3_600_000)
  const lines: Happened[] = []
  const [{ has }] = await tx<{ has: boolean }[]>`select to_regclass('public.lock_log') is not null as has`
  if (has) {
    const rows = await tx.unsafe<{ lock_id: string; report: string; at: Date }[]>(
      `select lock_id, report, occurred_at as at from lock_log
       where lock_id = any($1) and occurred_at between $2 and $3 order by occurred_at, id`,
      [lockIds, since, now],
    )
    for (const r of rows) {
      const line = happenedLine(doorOf.get(r.lock_id) ?? 'Lock', r.report, r.at)
      if (line) lines.push(line)
    }
    return lines
  }
  const locks = await tx<{ id: string; provider: string; seen: string | null }[]>`
    select resource_id as id, provider, doc ->> 'lastSeenAt' as seen from smart_locks where resource_id = any(${lockIds})`
  for (const l of locks) {
    const seen = l.seen ? new Date(l.seen) : null
    if (l.provider !== 'vendor_b' && seen && seen >= since && seen <= now) lines.push(happenedLine(doorOf.get(l.id)!, 'code_used', seen)!)
  }
  const reports = await tx<{ lock_id: string; summary: string; at: Date }[]>`
    select o.data ->> 'lockId' as lock_id, e.summary, e.occurred_at as at from events e
    join events o on o.job_id = e.job_id and o.kind = 'job_opened' and o.data ->> 'lockId' = any(${lockIds})
    where e.kind = 'device_reported' and e.occurred_at between ${since} and ${now}`
  for (const r of reports) {
    const report = /unreachable/i.test(r.summary) ? 'unreachable' : /code used/i.test(r.summary) ? 'code_used' : null
    const line = report && happenedLine(doorOf.get(r.lock_id) ?? 'Lock', report, r.at)
    if (line) lines.push(line)
  }
  return lines.sort((a, b) => a.at.localeCompare(b.at))
}

/** The building problems that touch the guest: open cases with an open job for a building or property above the unit. */
async function buildingProblems(tx: Tx, caseId: string, unitId: string) {
  const rows = await tx<{ case_id: string; title: string; booked_for: Date | null }[]>`
    select distinct on (c.id) c.id as case_id, c.title, j.booked_for
    from jobs j join properties p on p.resource_id = j.property_resource_id
    join case_jobs cj on cj.job_id = j.id join cases c on c.id = cj.case_id
    join units u on u.resource_id = ${unitId}
    where j.scope = 'multi_unit' and j.status not in ('done', 'cancelled') and c.status <> 'resolved' and c.id <> ${caseId}
      and (u.parent_pms_id = p.pms_id or u.parent_pms_id like p.pms_id || '.%')
    order by c.id, j.booked_for nulls last`
  const weekday = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', weekday: 'long' }).format(d)
  return rows.map((r) => ({ caseId: r.case_id, title: r.title, until: r.booked_for ? weekday(r.booked_for) : null }))
}

/** The case's running workflow and the step it is on. */
async function workflowOf(tx: Tx, caseId: string): Promise<NightBrief['workflow']> {
  const [run] = await tx<{ name: string; graph: { start: string | null; steps: { id: string; title: string; next?: Record<string, string> }[] }; current: string | null }[]>`
    select w.name, v.graph, r.current_step_id as current from workflow_runs r
    join workflows w on w.id = r.workflow_id join workflow_versions v on v.id = r.version_id
    where r.case_id = ${caseId} and r.status = 'running' limit 1`
  if (!run) return null
  const steps = workflowSteps(run.graph)
  const at = steps.findIndex((s) => s.id === run.current)
  return { name: run.name, step: at >= 0 ? steps[at].title : null, n: at >= 0 ? at + 1 : null, of: steps.length }
}

type CallRow = { id: string; case_id: string; reservation_resource_id: string; status: 'ringing' | 'live' | 'ended'; colleague_id: string | null; guest_language: string; rang_at: Date; answered_at: Date | null }

/** Everything the night call screen shows for a call; null when there is no such call. */
export async function briefOf(tx: Tx, callId: string, now: Date): Promise<NightBrief | null> {
  const [call] = await tx<CallRow[]>`
    select id::text, case_id, reservation_resource_id, status::text, colleague_id, guest_language, rang_at, answered_at from calls where id = ${callId}`
  if (!call) return null
  const stay = await loadStayDoors(tx, call.reservation_resource_id)
  if (!stay) return null

  const apartment = stay.doors.find((d) => d.door === (stay.backup?.door ?? 'apartment_door'))
  const [lock] = apartment?.lockId
    ? await tx<{ status: string; battery: number | null }[]>`select status, battery_level as battery from smart_locks where resource_id = ${apartment.lockId}`
    : []
  const doorDead = Boolean(lock && (lock.status !== 'online' || lock.battery === 0))
  const [batteryJob] = apartment?.lockId
    ? await tx<{ since: Date; status: string; title: string }[]>`
        select o.occurred_at as since, j.status::text, j.title from events o join jobs j on j.id = o.job_id
        where o.kind = 'job_opened' and o.data ->> 'lockId' = ${apartment.lockId} order by o.occurred_at desc limit 1`
    : []
  const battery = batteryJob ? Number(batteryJob.title.match(/\((\d+)%\)/)?.[1] ?? NaN) : NaN

  const guestLines = await tx<{ body: string }[]>`
    select body from messages where reservation_resource_id = ${call.reservation_resource_id} and author_kind = 'guest' order by created_at`
  const [keyGiven] = await tx`
    select 1 from events e join cases c on c.id = e.case_id
    where c.reservation_resource_id = ${call.reservation_resource_id} and e.kind = 'backup_key_given' limit 1`

  const team = await teamFor(tx, stay.city, 'property_management')
  const members = await tx<{ id: string; name: string; availability: string | null; phone: string | null }[]>`
    select id, name, doc -> 'attributes' ->> 'availability' as availability,
           (select c ->> 'value' from jsonb_array_elements(doc -> 'contacts') c where c ->> 'type' = 'phone' limit 1) as phone
    from people where parent_id = ${team} and type = 'Employee' and status = 'active' order by name`
  const onCall = onCallColleague(
    members.map((m) => ({ ...m, availability: m.availability ?? '' })),
    berlinDate(now),
  )
  const [called] = onCall
    ? await tx`select 1 from events where case_id = ${call.case_id} and kind = 'colleague_called' and data ->> 'personId' = ${onCall.id} limit 1`
    : []

  const steps = stepsNow({
    guestFirstName: stay.guestName.split(/\s+/)[0],
    doorDead,
    backup: stay.backup?.code ? { where: whereShort(stay.backup.where) } : null,
    keyGiven: Boolean(keyGiven),
    onCall: onCall ? { id: onCall.id, name: onCall.name, phone: onCall.phone, note: onCallNote(onCall.availability), called: Boolean(called) } : null,
    buildingProblems: await buildingProblems(tx, call.case_id, stay.unitId),
  })

  const others = (await nightCases(tx, { openOnly: true })).filter((c) => c.id !== call.case_id)
  return {
    call: {
      id: call.id,
      status: call.status,
      colleagueId: call.colleague_id,
      rangAt: call.rang_at.toISOString(),
      answeredAt: call.answered_at?.toISOString() ?? null,
    },
    caseId: call.case_id,
    caller: { name: stay.guestName, unitName: stay.unitName, language: call.guest_language },
    happened: await whatHappened(tx, stay, now),
    warnings: [
      batteryWarning(batteryJob ? { battery: Number.isNaN(battery) ? null : battery, since: batteryJob.since, closed: ['done', 'cancelled'].includes(batteryJob.status) } : null),
      guestPhoneWarning(guestLines.map((l) => l.body)),
    ].filter((w): w is Warning => w !== null),
    steps,
    workflow: await workflowOf(tx, call.case_id),
    after: afterSteps(steps),
    alsoOpen: others.slice(0, 5).map((c) => ({ caseId: c.id, title: c.place ? `${c.place} · ${lowerFirst(c.title)}` : c.title, mark: tonightMark(c) })),
  }
}

const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s)

/** "Only if the keypad does not work: a key box is in the bike room … Ask us for the code." → "a key box is in the bike room …" */
export function whereShort(where: string): string {
  return where.replace(/^only if[^:]*:\s*/i, '').replace(/\s*ask us for the code\.?/i, '').trim().replace(/\.$/, '')
}
