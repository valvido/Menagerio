// The night phone (package 16): Guest Communication answers guests from 07:00
// to 23:00, and one colleague holds the night phone in between. These are the
// night's decisions, without a database: when it is night, which shift a
// moment belongs to, what to warn the night colleague about, what to do now
// on a call, and how the morning handover marks each case.
import { atBerlin, berlinDate } from '../time/index.ts'

/** Guest Communication's day starts at 07:00 and ends at 23:00, Berlin time. */
export const DAY_STARTS = '07:00'
export const NIGHT_STARTS = '23:00'

const hourMinute = (at: Date) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at)

const addDays = (date: string, days: number) => {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** HH:MM in Berlin. */
export const berlinTime = hourMinute

/** Whether `at` falls in the night phone's hours (23:00 to 07:00, Berlin). */
export function isNight(at: Date): boolean {
  const t = hourMinute(at)
  return t >= NIGHT_STARTS || t < DAY_STARTS
}

/**
 * The night shift `at` belongs to: the one running, or during the day the
 * last one (its handover is what the day team works from).
 */
export function nightShiftOf(at: Date): { start: Date; end: Date } {
  const today = berlinDate(at)
  const t = hourMinute(at)
  const startDay = t >= NIGHT_STARTS ? today : addDays(today, -1)
  return { start: atBerlin(startDay, NIGHT_STARTS), end: atBerlin(addDays(startDay, 1), DAY_STARTS) }
}

export type Colleague = { id: string; name: string; availability: string }

/** Guest Communication's night phone: the colleague whose availability says so ("Night phone 23:00 to 07:00"). */
export function nightPhoneOf(team: readonly Colleague[]): Colleague | null {
  return team.find((c) => /\bnight phone\b/i.test(c.availability)) ?? null
}

/** Who takes over at 07:00: a colleague of the team whose shift starts then ("early shift 07:00 to 15:00"), never the night phone. */
export function dayShiftOf(team: readonly Colleague[]): Colleague | null {
  return team.find((c) => !/\bnight phone\b/i.test(c.availability) && /\b0?7:00\b/.test(c.availability)) ?? null
}

// ── Warnings the agent works out for the call ──────────────────────────────

export type Warning = { kind: 'battery_not_changed' | 'guest_phone_low'; text: string }

/**
 * A lock whose battery went critical before the call and whose job is still
 * open: nobody changed it. `since` is when the battery job was opened.
 */
export function batteryWarning(job: { battery: number | null; since: Date; closed: boolean } | null): Warning | null {
  if (!job || job.closed) return null
  const level = job.battery === null ? '' : ` (${job.battery}%)`
  return { kind: 'battery_not_changed', text: `Battery was critical${level} since ${hourMinute(job.since)}, nobody changed it.` }
}

/** The battery level a guest says their phone has ("My phone has 8% battery"), or null. */
export function phoneBatteryIn(text: string): number | null {
  if (!/\b(phone|battery|akku|handy|telefon)\b/i.test(text)) return null
  const match = text.match(/\b(\d{1,2})\s?%/)
  return match ? Number(match[1]) : null
}

/** A guest's phone about to die (20% or less, said in their latest words that name it): keep it short, the code goes by SMS too. */
export function guestPhoneWarning(guestLines: readonly string[]): Warning | null {
  for (const line of [...guestLines].reverse()) {
    const level = phoneBatteryIn(line)
    if (level === null) continue
    return level <= 20 ? { kind: 'guest_phone_low', text: `Guest phone at ${level}%: keep it short, send the code by SMS too.` } : null
  }
  return null
}

// ── Agent · do this now ────────────────────────────────────────────────────

export type NightStep =
  | { kind: 'send_key_box'; text: string; done: boolean }
  | { kind: 'call'; text: string; personId: string; name: string; phone: string | null; called: boolean }
  | { kind: 'tell_guest'; text: string; say: string }

export type StepFacts = {
  guestFirstName: string
  /** The apartment door's lock answers no more (dead battery, offline). */
  doorDead: boolean
  /** The stay's backup key, when the unit has one with a written-down code. */
  backup: { where: string } | null
  /** The guest already has the key box code (from the agent or this colleague). */
  keyGiven: boolean
  /** Property Management's colleague on call, with what their availability says besides that. */
  onCall: { id: string; name: string; phone: string | null; note: string | null; called: boolean } | null
  /** Open building problems that touch the guest's stay, e.g. no heating in the front building. */
  buildingProblems: { caseId: string; title: string; until: string | null }[]
}

/**
 * The steps for the night colleague on a call, in Arbio's order for a guest
 * who cannot get in: the backup key, then the colleague on call with the spare
 * keys, then what else the guest must know tonight. Steps that do not apply
 * are left out; a done step stays, marked done.
 */
export function stepsNow(f: StepFacts): NightStep[] {
  const steps: NightStep[] = []
  const stuck = f.doorDead && !f.keyGiven
  if (f.doorDead && f.backup) steps.push({ kind: 'send_key_box', text: `Backup key box · ${f.backup.where}`, done: f.keyGiven })
  if (f.onCall && (stuck || f.doorDead)) {
    const note = f.onCall.note ? ` · ${f.onCall.note}` : ''
    steps.push({
      kind: 'call',
      text: `${f.backup ? 'No key? ' : ''}Call ${f.onCall.name} · Property Management on call${note}`,
      personId: f.onCall.id,
      name: f.onCall.name,
      phone: f.onCall.phone,
      called: f.onCall.called,
    })
  }
  for (const p of f.buildingProblems) {
    const until = p.until ? ` until ${p.until}` : ''
    steps.push({
      kind: 'tell_guest',
      text: `Tell ${f.guestFirstName} now: ${lowerFirst(p.title)}${until} (case ${p.caseId}).`,
      say: `One more thing, ${f.guestFirstName}: ${lowerFirst(p.title)}${until}. We are on it and will keep you updated.`,
    })
  }
  return steps
}

/** What happens after the steps, so the night colleague knows nothing is left hanging. */
export function afterSteps(steps: readonly NightStep[]): string | null {
  return steps.some((s) => s.kind === 'send_key_box')
    ? 'After: a job stays open until the key is back · the cleaning partner checks it at the next cleaning.'
    : null
}

const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s)

/** "has a car and the spare keys box" from "On call Sat 28.11. and Sun 29.11. Has a car and the spare keys box." */
export function onCallNote(availability: string): string | null {
  const rest = availability
    .split(/(?<=\.)\s+(?=[A-Z])/)
    .filter((part) => !/\bon call\b/i.test(part))
    .join(' ')
    .trim()
  return rest ? rest.replace(/\.$/, '').replace(/^\p{Lu}/u, (c) => c.toLowerCase()) : null
}

// ── Cases at night and in the morning handover ─────────────────────────────

export type CaseStatus = 'needs_you' | 'in_progress' | 'waiting_on_guest' | 'resolved'
export type JobFacts = {
  title: string
  status: string
  urgency: 'urgent' | 'high' | 'medium' | 'low'
  dueAt: Date
  /** Who holds it, else the team it is handed to. */
  owner: string
}
export type NightCase = {
  id: string
  title: string
  place: string | null
  status: CaseStatus
  /** The latest thing that happened, for colleagues. */
  lastNote: string | null
  jobs: JobFacts[]
}

export type Mark = 'solved' | 'contained' | 'open'
export const MARK_LABEL: Record<Mark, string> = { solved: 'Solved', contained: 'Contained', open: 'Open' }

const isOpenJob = (j: JobFacts) => j.status !== 'done' && j.status !== 'cancelled'

/**
 * How a case leaves the night. **Solved**: it is resolved. **Open**: it waits
 * for a person, or a job that must not wait (urgent, high, or due by the end
 * of the shift) is still open, so the day shift acts first thing.
 * **Contained**: the rest; work is out or the guest is informed, nothing burns.
 */
export function markOf(c: NightCase, shiftEnd: Date): Mark {
  if (c.status === 'resolved') return 'solved'
  if (c.status === 'needs_you') return 'open'
  const pressing = c.jobs.filter(isOpenJob).some((j) => j.urgency === 'urgent' || j.urgency === 'high' || j.dueAt <= shiftEnd)
  return pressing ? 'open' : 'contained'
}

/**
 * How another open case reads during the night, beside a call: **contained**
 * while work for it is out (an open job), **watch** while nothing is out and
 * it may come back (the guest may write again).
 */
export function tonightMark(c: NightCase): 'contained' | 'watch' {
  return c.jobs.some(isOpenJob) ? 'contained' : 'watch'
}

const sentence = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`)

/** The agent's draft of a case's line in the handover: what happened last, and what is still open and with whom. */
export function handoverLine(c: NightCase): string {
  const parts: string[] = []
  if (c.lastNote) parts.push(sentence(c.lastNote))
  const open = c.jobs.filter(isOpenJob)
  if (open.length) parts.push(`Still open: ${open.map((j) => `${j.title} (${j.owner})`).join('; ')}.`)
  else if (c.status !== 'resolved') parts.push('No job open.')
  return parts.join(' ')
}

export type HandoverDraftLine = { caseId: string; mark: Mark; title: string; line: string }

/** One line per case, the open ones first, then contained, then solved. */
export function handoverDraft(cases: readonly NightCase[], shiftEnd: Date): HandoverDraftLine[] {
  const order: Mark[] = ['open', 'contained', 'solved']
  return cases
    .map((c) => ({ caseId: c.id, mark: markOf(c, shiftEnd), title: c.place ? `${c.title} · ${c.place}` : c.title, line: handoverLine(c) }))
    .sort((a, b) => order.indexOf(a.mark) - order.indexOf(b.mark) || a.caseId.localeCompare(b.caseId, 'en', { numeric: true }))
}

export type NightLog = { callsTaken: number; callsToBuildingManagement: number; updatesToGuests: number }

/** The night log from what the night recorded. */
export function nightLog(facts: {
  callsAnswered: number
  colleagueCalls: { buildingManagement: boolean }[]
  messagesToGuests: number
}): NightLog {
  return {
    callsTaken: facts.callsAnswered,
    callsToBuildingManagement: facts.colleagueCalls.filter((c) => c.buildingManagement).length,
    updatesToGuests: facts.messagesToGuests,
  }
}
