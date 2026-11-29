// A case's conversation and timeline in one list: the guest's messages, the
// agent's and colleagues' replies, agent drafts, and events. Pure, no React.
// Words follow GLOSSARY.md: Visibility, Agent draft.
import type { Tables } from '../../../../domain/db.types'
import { citationsFromEventData, type PlaybookCitation } from '../../../../domain/playbook'
import { emailFromEventData, type EmailOnTimeline } from './emails'

export type MessageRow = Tables<'messages'>
export type EventRow = Tables<'events'>
type CaseSummary = Pick<Tables<'cases'>, 'id' | 'title' | 'status'>

export type PriorCaseThread = {
  caseId: string
  title: string | null
  status: Tables<'cases'>['status'] | null
  items: TimelineItem[]
}

export type EventTimelineItem = Extract<TimelineItem, { type: 'event' }>
export type DisplayTimelineItem = TimelineItem | { type: 'event_group'; key: string; events: EventTimelineItem[] }

export type TimelineItem =
  | {
      type: 'message'
      key: string
      at: string
      /** Which side and look: guest left, agent and colleague right; system lines for automatic messages. */
      from: 'guest' | 'agent' | 'colleague' | 'system'
      author: string
      body: string
      /** Photos the guest attached (storage paths); usually none. */
      photos: string[]
      internal: boolean
      /** Set on agent drafts: open, sent or dismissed. A sent draft also has the message really sent. */
      draft: MessageRow['draft_status']
      /** This message is a colleague sending a draft, edited or as it was. */
      fromDraft: boolean
    }
  | { type: 'event'; key: string; at: string; summary: string; internal: boolean; actor: EventRow['actor_kind']; citations?: PlaybookCitation[]; email?: EmailOnTimeline }

const authorOf = (m: MessageRow) => {
  switch (m.author_kind) {
    case 'guest':
      return 'Guest'
    case 'agent':
      return m.draft_status ? 'Agent draft' : 'Agent'
    case 'colleague':
      return m.author_name ?? 'Colleague'
    default:
      return m.author_name ?? 'Arbio (automatic message)'
  }
}

/**
 * Messages and events in time order (messages first when both share a
 * moment, so the reply comes before the step it caused).
 */
export function caseTimeline(messages: readonly MessageRow[], events: readonly EventRow[]): TimelineItem[] {
  const items: (TimelineItem & { order: number })[] = [
    ...messages.map((m) => ({
      type: 'message' as const,
      key: `m-${m.id}`,
      at: m.created_at,
      from: m.author_kind === 'partner' || m.author_kind === 'owner' ? ('system' as const) : m.author_kind,
      author: authorOf(m),
      body: m.body,
      photos: m.photo_paths ?? [],
      internal: m.visibility === 'internal',
      draft: m.draft_status,
      fromDraft: m.draft_id !== null,
      order: 0,
    })),
    // The agent's own record of each call (agent_called) is for Agent control; the case shows what the call did.
    ...events.filter((e) => e.kind !== 'agent_called').map((e) => {
      const citations = e.kind === 'knowledge_used' ? citationsFromEventData(e.data) : []
      const email = e.kind === 'email_sent' ? emailFromEventData(e.data) : null
      return {
        type: 'event' as const,
        key: `e-${e.id}`,
        at: e.occurred_at,
        summary: e.summary,
        internal: e.visibility === 'internal',
        actor: e.actor_kind,
        ...(citations.length ? { citations } : {}),
        ...(email ? { email } : {}),
        order: 1,
      }
    }),
  ]
  return items
    .sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime() || a.order - b.order || a.key.localeCompare(b.key))
    .map(({ order, ...item }) => (void order, item))
}

/** The agent's newest open draft on a case, which a colleague can send or dismiss. Older open drafts are superseded. */
export function openDraft(messages: readonly MessageRow[]): MessageRow | null {
  const drafts = messages.filter((m) => m.draft_status === 'open')
  return drafts.reduce<MessageRow | null>((latest, m) => (!latest || m.created_at > latest.created_at ? m : latest), null)
}

/**
 * Splits a reservation's messages into earlier/other cases (shown collapsed for progressive disclosure)
 * and messages belonging to the open case (or not tied to a specific case).
 */
export function splitPriorCases(
  messages: readonly MessageRow[],
  currentCaseId: string,
  cases: readonly CaseSummary[],
): { priorCases: PriorCaseThread[]; currentMessages: MessageRow[] } {
  const byCaseId = new Map(cases.map((c) => [c.id, c]))
  const grouped = new Map<string, MessageRow[]>()
  const currentMessages: MessageRow[] = []

  for (const m of messages) {
    if (m.case_id && m.case_id !== currentCaseId) {
      const list = grouped.get(m.case_id) ?? []
      list.push(m)
      grouped.set(m.case_id, list)
    } else {
      currentMessages.push(m)
    }
  }

  const priorCases: PriorCaseThread[] = [...grouped.entries()]
    .map(([caseId, msgs]) => {
      const meta = byCaseId.get(caseId)
      return {
        caseId,
        title: meta?.title ?? null,
        status: meta?.status ?? null,
        items: caseTimeline(msgs, []),
      }
    })
    .sort((a, b) => new Date(a.items[0]?.at ?? 0).getTime() - new Date(b.items[0]?.at ?? 0).getTime())

  return { priorCases, currentMessages }
}

const isPlainInternalEvent = (item: TimelineItem): item is EventTimelineItem =>
  item.type === 'event' && item.internal && !item.citations?.length && !item.email

/**
 * Collapses runs of 2+ consecutive internal log events (without citations or emails) into a single
 * expandable activity summary so the conversation stays readable instead of flooding with system logs.
 */
export function groupTimelineEvents(timeline: readonly TimelineItem[]): DisplayTimelineItem[] {
  const out: DisplayTimelineItem[] = []
  let run: EventTimelineItem[] = []

  const flush = () => {
    if (run.length === 0) return
    if (run.length === 1) out.push(run[0])
    else out.push({ type: 'event_group', key: `eg-${run[0].key}-${run.length}`, events: run })
    run = []
  }

  for (const item of timeline) {
    if (isPlainInternalEvent(item)) {
      run.push(item)
    } else {
      flush()
      out.push(item)
    }
  }
  flush()
  return out
}
