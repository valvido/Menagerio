// The morning handover: the agent drafts one line per case the night worked
// on, marked solved, contained or open, plus the night log. The night
// colleague edits it and hands it to the day shift; the day team confirms it
// owns each case.
import { dayShiftOf, handoverDraft, nightLog, nightShiftOf, type Mark, type NightLog } from '../../../domain/night/index.ts'
import { addToTimeline } from '../../casework/index.ts'
import type { Tx } from '../../postgres/index.ts'
import { nightCases } from './cases.ts'

export type HandoverLine = {
  caseId: string
  mark: Mark
  title: string
  line: string
  confirmedBy: { id: string; name: string } | null
}

export type Handover = {
  /** Null while it is the agent's draft; the handover's id once handed. */
  id: string | null
  shiftStart: string
  shiftEnd: string
  from: { id: string; name: string } | null
  to: { id: string; name: string } | null
  /** Guest Communication, for choosing whom to hand to. */
  team: { id: string; name: string }[]
  lines: HandoverLine[]
  log: NightLog
  handedAt: string | null
}

const GUEST_COMM = `(select id from people where type = 'Team' and name like 'guest_comm%' order by name limit 1)`

async function guestCommunication(tx: Tx) {
  return tx.unsafe<{ id: string; name: string; availability: string }[]>(
    `select id, name, coalesce(doc -> 'attributes' ->> 'availability', '') as availability
     from people where parent_id = ${GUEST_COMM} and type = 'Employee' and status = 'active' order by name`,
  )
}

/** What the night recorded: calls the night phone answered, calls it made to building management, updates sent to guests. */
async function logOf(tx: Tx, shift: { start: Date; end: Date }, now: Date, nightPhone: string | null): Promise<NightLog> {
  const until = now < shift.end ? now : shift.end
  const [{ answered }] = await tx<{ answered: number }[]>`
    select count(*)::int as answered from calls
    where answered_at between ${shift.start} and ${until} and (${nightPhone}::text is null or colleague_id = ${nightPhone})`
  const calls = await tx<{ bm: boolean }[]>`
    select (kind = 'partner_reported' or coalesce((data ->> 'buildingManagement')::boolean, false)) as bm from events
    where occurred_at between ${shift.start} and ${until}
      and (kind = 'colleague_called' or (kind = 'partner_reported' and data ->> 'channel' = 'phone' and summary ~* '(hausverwaltung|building management)'))`
  const [{ sent }] = await tx<{ sent: number }[]>`
    select count(*)::int as sent from messages
    where created_at between ${shift.start} and ${until} and author_kind in ('agent', 'colleague') and visibility = 'guest' and draft_status is null`
  return nightLog({ callsAnswered: answered, colleagueCalls: calls.map((c) => ({ buildingManagement: c.bm })), messagesToGuests: sent })
}

/** The handover of the night `now` belongs to: as handed, or the agent's draft. */
export async function handoverOf(tx: Tx, now: Date): Promise<Handover> {
  const shift = nightShiftOf(now)
  const team = await guestCommunication(tx)
  const nightPhone = team.find((c) => /\bnight phone\b/i.test(c.availability)) ?? null
  const names = new Map(team.map((c) => [c.id, c.name]))
  const person = (id: string | null) => (id ? { id, name: names.get(id) ?? id } : null)
  const cases = await nightCases(tx, { since: shift.start })
  const titles = new Map(cases.map((c) => [c.id, c.place ? `${c.title} · ${c.place}` : c.title]))

  const [saved] = await tx<{ id: string; from_id: string; to_id: string; log: NightLog; handed_at: Date }[]>`
    select id::text, from_id, to_id, log, handed_at from shift_handovers where shift_start = ${shift.start}`
  const base = { shiftStart: shift.start.toISOString(), shiftEnd: shift.end.toISOString(), team: team.map(({ id, name }) => ({ id, name })) }
  if (saved) {
    const rows = await tx<{ case_id: string; mark: Mark; line: string; confirmed_by_id: string | null; title: string }[]>`
      select h.case_id, h.mark, h.line, h.confirmed_by_id, c.title from shift_handover_cases h join cases c on c.id = h.case_id
      where h.handover_id = ${saved.id}
      order by array_position(array['open', 'contained', 'solved'], h.mark), h.case_id`
    return {
      ...base,
      id: saved.id,
      from: person(saved.from_id),
      to: person(saved.to_id),
      lines: rows.map((r) => ({ caseId: r.case_id, mark: r.mark, title: titles.get(r.case_id) ?? r.title, line: r.line, confirmedBy: person(r.confirmed_by_id) })),
      log: saved.log,
      handedAt: saved.handed_at.toISOString(),
    }
  }
  const draft = handoverDraft(cases, shift.end)
  return {
    ...base,
    id: null,
    from: nightPhone ? person(nightPhone.id) : null,
    to: person(dayShiftOf(team)?.id ?? null),
    lines: draft.map((l) => ({ ...l, confirmedBy: null })),
    log: await logOf(tx, shift, now, nightPhone?.id ?? null),
    handedAt: null,
  }
}

export type HandOverInput = { toId: string; lines: { caseId: string; mark: Mark; line: string }[] }
export type HandOverResult = { ok: true; id: string } | { ok: false; code: 'not_allowed' | 'conflict' | 'not_found'; reason: string }

/** The night colleague hands the night, as edited, to the day shift. Once per night. */
export async function handOver(tx: Tx, by: string, input: HandOverInput, now: Date): Promise<HandOverResult> {
  const shift = nightShiftOf(now)
  const team = await guestCommunication(tx)
  const to = team.find((c) => c.id === input.toId)
  if (!to) return { ok: false, code: 'not_found', reason: 'hand to a colleague of Guest Communication' }
  if (to.id === by) return { ok: false, code: 'conflict', reason: 'hand the night to someone else' }
  const known = new Set((await tx<{ id: string }[]>`select id from cases where id = any(${input.lines.map((l) => l.caseId)})`).map((r) => r.id))
  const unknown = input.lines.find((l) => !known.has(l.caseId))
  if (unknown) return { ok: false, code: 'not_found', reason: `no case ${unknown.caseId}` }

  const [row] = await tx<{ id: string }[]>`
    insert into shift_handovers (shift_start, from_id, to_id, log, handed_at)
    values (${shift.start}, ${by}, ${to.id}, ${tx.json((await logOf(tx, shift, now, by)) as never)}, ${now})
    on conflict (shift_start) do nothing returning id::text`
  if (!row) return { ok: false, code: 'conflict', reason: 'this night was handed over already' }
  for (const l of input.lines) {
    await tx`insert into shift_handover_cases (handover_id, case_id, mark, line) values (${row.id}, ${l.caseId}, ${l.mark}, ${l.line})`
    await addToTimeline(
      tx,
      { caseId: l.caseId, kind: 'shift_handed_over', actor: { kind: 'colleague', personId: by }, visibility: 'internal', summary: `Night handover to ${to.name}: ${l.mark}. ${l.line}`, data: { handoverId: row.id, mark: l.mark } },
      now,
    )
  }
  return { ok: true, id: row.id }
}

/** A colleague of the day team confirms they own a case from the handover. Once per case. */
export async function confirmOwner(tx: Tx, by: string, handoverId: string, caseId: string, now: Date): Promise<HandOverResult> {
  const [row] = await tx<{ confirmed_by_id: string | null }[]>`
    select confirmed_by_id from shift_handover_cases where handover_id = ${handoverId} and case_id = ${caseId} for update`
  if (!row) return { ok: false, code: 'not_found', reason: 'this case is not in the handover' }
  if (row.confirmed_by_id) return row.confirmed_by_id === by ? { ok: true, id: handoverId } : { ok: false, code: 'conflict', reason: 'a colleague owns it already' }
  await tx`update shift_handover_cases set confirmed_by_id = ${by}, confirmed_at = ${now} where handover_id = ${handoverId} and case_id = ${caseId}`
  const [me] = await tx<{ name: string }[]>`select name from people where id = ${by}`
  await addToTimeline(
    tx,
    { caseId, kind: 'shift_handover_confirmed', actor: { kind: 'colleague', personId: by }, visibility: 'internal', summary: `${me?.name ?? 'A colleague'} owns the case from the day shift`, data: { handoverId } },
    now,
  )
  return { ok: true, id: handoverId }
}
