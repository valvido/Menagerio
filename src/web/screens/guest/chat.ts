// What the guest's chat shows, in order: messages, system lines for
// guest-visible events, and the guest's own messages still on their way.
// Pure: no React, no I/O.
import type { Database } from '../../../domain/db.types.ts'

type Tables = Database['public']['Tables']
export type MessageRow = Pick<Tables['messages']['Row'], 'id' | 'author_kind' | 'author_name' | 'body' | 'created_at' | 'visibility'> &
  Partial<Pick<Tables['messages']['Row'], 'photo_paths'>>
/** kind: which step it was, e.g. door_unlock when the agent opened a door (package 17). */
export type EventRow = Pick<Tables['events']['Row'], 'id' | 'guest_line' | 'occurred_at' | 'visibility'> & { kind?: string }

/** A message the guest sent from this screen that the chat has not shown yet. */
export type Pending = {
  /** The event id it was sent with; sending again reuses it. */
  id: string
  text: string
  /** sending: on its way to casework. sent: handled, the chat shows it once it arrives. failed: try again. */
  state: 'sending' | 'sent' | 'failed'
  /** It has arrived once the chat has this many guest messages with its text. */
  waitsFor: number
  /** How many answers the chat had when it was sent: it is answered once there is one more. */
  repliesBefore: number
  /** How the guest said it. Default chat. */
  channel?: 'chat' | 'voice'
  /** The photos attached, as stored (sent with the message). */
  photos?: string[]
  /** The same photos as local previews, shown until the message arrives. */
  previews?: string[]
}

export type ChatItem =
  | { kind: 'message'; id: string; from: 'guest' | 'agent' | 'human'; author: string; text: string; at: string; photos: string[] }
  | { kind: 'line'; id: string; text: string; at: string }
  /** The agent opened a door, or gave the backup key: a card in the chat (design/screens/Demo-Chat). */
  | { kind: 'door'; id: string; text: string; at: string; how: 'remote' | 'backup_key' }
  | { kind: 'pending'; id: string; text: string; state: Pending['state']; previews: string[] }

/** The guest-visible events that are a door opening for the guest. */
const DOOR_EVENTS: Record<string, 'remote' | 'backup_key'> = { door_unlock: 'remote', backup_key_given: 'backup_key' }

/** The quick replies after the agent opened the door or gave the backup key. */
export const INSIDE_REPLIES = ['Yes, I’m in', 'Still locked', 'Talk to a person'] as const

/**
 * Whether the chat offers the quick replies "Yes, I'm in" and "Still locked":
 * the agent opened a door or gave the backup key, and the guest has not
 * written since.
 */
export function asksIfInside(items: readonly ChatItem[]): boolean {
  const door = items.findLastIndex((i) => i.kind === 'door')
  if (door < 0) return false
  return !items.slice(door + 1).some((i) => i.kind === 'pending' || (i.kind === 'message' && i.from === 'guest'))
}

/** The agent's name as guests see it. */
export const AGENT_NAME = 'Arbio'

const normal = (text: string) => text.trim()

/** How many guest messages with this text the chat has. Used to tell when a pending message has arrived. */
export function guestMessagesWith(messages: readonly MessageRow[], text: string): number {
  return messages.filter((m) => m.author_kind === 'guest' && normal(m.body) === normal(text)).length
}

function fromOf(m: MessageRow): { from: 'guest' | 'agent' | 'human'; author: string } {
  switch (m.author_kind) {
    case 'guest':
      return { from: 'guest', author: 'You' }
    case 'colleague':
      return { from: 'human', author: m.author_name ?? 'Arbio team' }
    default:
      // The agent, and Arbio's automatic messages.
      return { from: 'agent', author: m.author_name ?? AGENT_NAME }
  }
}

/**
 * The chat, oldest first. Only guest-visible rows are shown, whatever arrives.
 * Events with a guest line become system lines between the messages. A pending
 * message stays at the end until its copy has arrived.
 */
export function chatItems(messages: readonly MessageRow[], events: readonly EventRow[], pending: readonly Pending[]): ChatItem[] {
  const timed: (ChatItem & { at: string })[] = [
    ...messages
      .filter((m) => m.visibility === 'guest')
      .map((m) => ({ kind: 'message' as const, id: m.id, ...fromOf(m), text: m.body, at: m.created_at, photos: m.photo_paths ?? [] })),
    ...events
      .filter((e) => e.visibility === 'guest' && e.guest_line)
      .map((e) =>
        e.kind && DOOR_EVENTS[e.kind]
          ? { kind: 'door' as const, id: `event-${e.id}`, text: e.guest_line!, at: e.occurred_at, how: DOOR_EVENTS[e.kind] }
          : { kind: 'line' as const, id: `event-${e.id}`, text: e.guest_line!, at: e.occurred_at },
      ),
  ]
  // At the same moment: messages before lines, and the guest before the answer.
  const rank = (i: ChatItem) => (i.kind === 'message' ? (i.from === 'guest' ? 0 : 1) : i.kind === 'door' ? 1 : 2)
  timed.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || rank(a) - rank(b))

  const waiting = stillPending(messages, pending)
  return [...timed, ...waiting.map((p) => ({ kind: 'pending' as const, id: p.id, text: p.text, state: p.state, previews: p.previews ?? [] }))]
}

/** The answers in the chat: what the agent, a colleague or Arbio itself wrote to the guest. */
const answersIn = (messages: readonly MessageRow[]) => messages.filter((m) => m.visibility === 'guest' && m.author_kind !== 'guest').length

/** The pending messages that have not arrived in the chat yet. */
export function stillPending(messages: readonly MessageRow[], pending: readonly Pending[]): Pending[] {
  return pending.filter((p) => guestMessagesWith(messages, p.text) < p.waitsFor)
}

/**
 * A new pending message. It waits for one more copy of its text than the chat
 * has now, counting the copies still on their way, so two identical messages
 * each wait for their own. It also notes how many answers the chat has now,
 * so the screen can tell when its own answer came.
 */
export function newPending(
  messages: readonly MessageRow[],
  pending: readonly Pending[],
  id: string,
  text: string,
  channel: 'chat' | 'voice' = 'chat',
): Pending {
  const onTheWay = stillPending(messages, pending).filter((p) => normal(p.text) === normal(text)).length
  return { id, text: normal(text), state: 'sending', waitsFor: guestMessagesWith(messages, text) + onTheWay + 1, repliesBefore: answersIn(messages), channel }
}

/**
 * The agent is working on an answer while a message is on its way, until its
 * answer (or a colleague's) is in the chat. A workflow can keep the agent busy
 * after its first answer; the guest already has what they asked for then.
 */
export function agentThinking(messages: readonly MessageRow[], pending: readonly Pending[]): boolean {
  return agentStage(messages, pending) !== 'none'
}

/**
 * Where a message on its way is.
 * waiting: sent, but not in the chat yet, so the agent does not have it.
 * thinking: it is in the chat and the agent works on its answer.
 * none: nothing is on its way, or the answer is in the chat.
 */
export type AgentStage = 'none' | 'waiting' | 'thinking'

export function agentStage(messages: readonly MessageRow[], pending: readonly Pending[]): AgentStage {
  const sending = pending.filter((p) => p.state === 'sending')
  if (sending.length === 0) return 'none'
  if (stillPending(messages, sending).length > 0) return 'waiting'
  // Answered once the chat has more answers than when the message was sent. Counted, not read from the
  // rows' times: on the hosted app (a frozen clock, several server instances) a new row can carry an
  // earlier time than rows written before it, and the newest row by time is then an old answer.
  const answers = answersIn(messages)
  return sending.some((p) => answers <= p.repliesBefore) ? 'thinking' : 'none'
}
