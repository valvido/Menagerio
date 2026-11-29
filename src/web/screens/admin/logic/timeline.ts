// A case's conversation and timeline in one list: the guest's messages, the
// agent's and colleagues' replies, agent drafts, and events. Pure, no React.
// Words follow GLOSSARY.md: Visibility, Agent draft.
import type { Tables } from '../../../../domain/db.types'
import { citationsFromEventData, type PlaybookCitation } from '../../../../domain/playbook'
import { emailFromEventData, type EmailOnTimeline } from './emails'

export type MessageRow = Tables<'messages'>
export type EventRow = Tables<'events'>

export type TimelineItem =
  | {
      type: 'message'
      key: string
      at: string
      /** Which side and look: guest left, agent and colleague right; system lines for automatic messages. */
      from: 'guest' | 'agent' | 'colleague' | 'system'
      author: string
      body: string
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
