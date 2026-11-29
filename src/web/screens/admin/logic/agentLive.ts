// The agent's live view of a case (package 17, design/screens/Demo-Agent):
// every step the agent took, in order, from what casework recorded. The
// guest's message, who it is, the lock data, the rule check, the action and
// the lock's confirmation, what the agent waits for, and the work that follows.
// Pure, no React.
import { citationsFromEventData, type PlaybookCitation } from '../../../../domain/playbook'
import { berlinDate } from '../../../../domain/time'
import type { Stay } from '../data'
import type { JobRow } from './cases'
import { clockTime, dayAndTime } from './time'
import type { EventRow, MessageRow } from './timeline'

/**
 * done: happened. ok: a check passed or an action worked. bad: refused or
 * failed. now: what the agent waits for at this moment. next: work still to do.
 */
export type StepTone = 'done' | 'ok' | 'bad' | 'now' | 'next'

export type AgentStep = {
  key: string
  /** When it happened; null for work still to do. */
  at: string | null
  label: string
  text: string
  detail?: string
  citations?: PlaybookCitation[]
  tone: StepTone
}

type Data = Record<string, unknown>
const dataOf = (e: EventRow): Data => (e.data && typeof e.data === 'object' && !Array.isArray(e.data) ? (e.data as Data) : {})

const DOOR: Record<string, string> = { gate: 'courtyard gate', house_door: 'house door', apartment_door: 'apartment door' }

const seconds = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(iso))

/** What ends a wait: the guest wrote, confirmed, a person took over or the wait was escalated. */
const ENDS_WAIT = new Set(['guest_confirmed', 'wait_escalated', 'needs_you', 'taken_over', 'case_resolved'])

/** One internal event as a step; null for events the live view leaves out. */
function eventStep(e: EventRow): Omit<AgentStep, 'key' | 'at'> | null {
  const data = dataOf(e)
  switch (e.kind) {
    case 'lock_checked': {
      const doors = Array.isArray(data.doors) ? (data.doors as { reachable?: boolean | null }[]) : []
      return { label: 'Lock data', text: e.summary, tone: doors.some((d) => d.reachable === false) ? 'bad' : 'done' }
    }
    case 'rule_checked':
      return { label: 'Rule check', text: e.summary, tone: data.allowed ? 'ok' : 'bad' }
    case 'door_unlock': {
      const door = DOOR[String(data.door)] ?? 'door'
      if (data.result === 'opened') {
        const confirmed = typeof data.confirmedAt === 'string' ? data.confirmedAt : e.occurred_at
        return { label: 'Unlocked', text: `Unlocked · confirmed by lock ${seconds(confirmed)}`, detail: `Unlock command sent to the ${door}`, tone: 'ok' }
      }
      if (data.result === 'unreachable') return { label: 'Unlock failed', text: e.summary, detail: 'The lock did not answer the unlock command', tone: 'bad' }
      return { label: 'Not opened', text: e.summary, tone: 'bad' }
    }
    case 'backup_key_given':
      return { label: 'Backup key', text: e.summary, detail: e.why ?? undefined, tone: 'ok' }
    case 'backup_key_refused':
      return { label: 'No backup key', text: e.summary, tone: 'bad' }
    case 'night_phone_told':
      return { label: 'Night phone', text: e.summary, tone: 'done' }
    case 'agent_waiting':
      return { label: 'Waiting', text: e.summary, tone: 'now' }
    case 'wait_escalated':
      return { label: 'Escalated', text: e.summary, tone: 'bad' }
    case 'guest_confirmed':
      return { label: 'Guest confirmed', text: e.summary, tone: 'ok' }
    case 'needs_you':
      return { label: 'Handed to a person', text: e.why ?? e.summary, tone: 'bad' }
    case 'taken_over':
    case 'handed_back':
      return { label: e.kind === 'taken_over' ? 'Taken over' : 'Handed back', text: e.summary, tone: 'done' }
    case 'case_opened':
      return { label: 'Case opened', text: e.summary, tone: 'done' }
    case 'rule_followed':
      return { label: 'Playbook', text: e.summary, tone: 'done' }
    case 'knowledge_used': {
      const citations = citationsFromEventData(e.data)
      return { label: 'Playbook Brain', text: e.summary, tone: 'done', ...(citations.length ? { citations } : {}) }
    }
    case 'job_opened':
    case 'job_linked':
      return { label: 'Job', text: e.summary, tone: 'done' }
    case 'agent_tool_refused':
      return { label: 'Refused', text: e.summary, tone: 'bad' }
    case 'agent_suggested':
      return { label: 'Suggested', text: e.summary, tone: 'done' }
    case 'draft_replaced':
    case 'copilot_noted':
      return null
    default: {
      const label = e.kind.replaceAll('_', ' ')
      return { label: label.charAt(0).toUpperCase() + label.slice(1), text: e.summary, tone: 'done' }
    }
  }
}

/** "Daniel Okafor · rsv-198d6c3f0eda · Booking.com · check-in today". */
function identified(stay: Stay, at: string): string {
  const checkIn = stay.arrival === berlinDate(new Date(at)) ? 'check-in today' : `check-in ${stay.arrival}`
  return [stay.guestName, stay.id, stay.channel, checkIn].filter(Boolean).join(' · ')
}

/**
 * The steps of one case, oldest first, then the open work that follows. The
 * guest's messages come from the whole conversation but only those of this
 * case count. A wait the guest answered, or that a person took over, is done.
 */
export function agentSteps(input: {
  caseId: string
  messages: readonly MessageRow[]
  events: readonly EventRow[]
  stay: Stay | undefined
  jobs: readonly JobRow[]
  teamName: (teamId: string) => string
}): AgentStep[] {
  const guestMessages = input.messages.filter((m) => m.case_id === input.caseId && m.author_kind === 'guest' && m.visibility === 'guest')
  const internal = input.events.filter((e) => e.case_id === input.caseId && e.visibility === 'internal')

  const timed: (AgentStep & { at: string; order: number })[] = []
  guestMessages.forEach((m, i) => {
    timed.push({ key: `m-${m.id}`, at: m.created_at, label: 'Guest message', text: `“${m.body}”`, tone: 'done', order: 0 })
    if (i === 0 && input.stay) timed.push({ key: 'identified', at: m.created_at, label: 'Identified', text: identified(input.stay, m.created_at), tone: 'done', order: 1 })
  })
  for (const e of internal) {
    const step = eventStep(e)
    if (step) timed.push({ key: `e-${e.id}`, at: e.occurred_at, ...step, order: 2 })
  }
  timed.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.order - b.order || a.key.localeCompare(b.key, undefined, { numeric: true }))

  // A wait is over once the guest wrote again or something ended it.
  const steps: AgentStep[] = timed.map(({ order, ...step }, i) => {
    void order
    if (step.tone !== 'now') return step
    const later = timed.slice(i + 1)
    const over = later.some((s) => s.label === 'Guest message') || internal.some((e) => ENDS_WAIT.has(e.kind) && Date.parse(e.occurred_at) >= Date.parse(step.at))
    return over ? { ...step, tone: 'done' } : step
  })

  const open = input.jobs.filter((j) => j.status !== 'done' && j.status !== 'cancelled')
  for (const job of open) {
    steps.push({
      key: `j-${job.id}`,
      at: null,
      label: 'Follow-up',
      text: `Job for ${input.teamName(job.handed_to_id)}: ${job.title}`,
      detail: `${job.id} · due ${dayAndTime(new Date(job.due_at))}`,
      tone: 'next',
    })
  }
  return steps
}

/** The step the agent is on: what it waits for, or else the latest step. */
export function currentStep(steps: readonly AgentStep[]): AgentStep | null {
  return steps.find((s) => s.tone === 'now') ?? [...steps].reverse().find((s) => s.at !== null) ?? null
}

/** The time a step shows: its clock time, or "next" for work still to do. */
export const stepTime = (step: AgentStep) => (step.at ? clockTime(step.at) : 'next')
