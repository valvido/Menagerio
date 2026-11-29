// The Conversations inbox: one row per guest conversation, who owns it, which
// come first, which count as live, and the filters. Pure, no React.
// A conversation is all of a reservation's messages (the guest's thread, as the
// case screen shows it). Words follow GLOSSARY.md: Owner, Needs you.
import type { CaseRow } from './cases'
import { HOUR } from './time'
import type { MessageRow } from './timeline'

export type ConversationChannel = 'chat' | 'call' | 'sms' | 'email'

/** Who answers the guest: the agent, or the colleague who took over. */
export type ConversationOwner = { kind: 'agent' } | { kind: 'colleague'; personId: string }

export type Conversation = {
  reservationId: string
  /** The case the conversation opens on: the one that needs a person, else the newest open one, else the newest. Null when the agent answered without a case. */
  caseId: string | null
  needsYou: boolean
  owner: ConversationOwner
  /** The newest message the guest could read or wrote (no agent drafts, no internal notes). */
  last: { body: string; at: string; from: MessageRow['author_kind'] }
  /** How the guest talks to us: the channel of their newest message. */
  channel: ConversationChannel
  /** The guest's language, guessed from what they wrote; null when unsure. */
  language: Language | null
}

export type ConversationFilter = 'needs' | 'all' | 'mine' | 'agent'

/** A conversation is live while its newest message is less than an hour old. */
export const LIVE_FOR = HOUR

const CHANNEL: Record<MessageRow['channel'], ConversationChannel> = { chat: 'chat', voice: 'call', phone: 'call', sms: 'sms', email: 'email' }

/** Sent to or written by the guest: agent drafts and internal notes are not part of what the guest saw. */
const seenByGuest = (m: MessageRow) => m.visibility === 'guest' && m.draft_status === null

const newestFirst = (a: { at: string }, b: { at: string }) => new Date(b.at).getTime() - new Date(a.at).getTime()

/** Whether a reservation has a conversation to open: a message the guest saw. Nobody writes to a guest before there is something to tell. */
export const hasConversation = (messages: readonly MessageRow[], reservationId: string) =>
  messages.some((m) => m.reservation_resource_id === reservationId && seenByGuest(m))

function caseToOpen(cases: CaseRow[]): CaseRow | null {
  const byUpdate = [...cases].sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id.localeCompare(a.id))
  return byUpdate.find((c) => c.status === 'needs_you') ?? byUpdate.find((c) => c.status !== 'resolved') ?? byUpdate[0] ?? null
}

/**
 * Every guest conversation, the ones that need a person first, then the most
 * recent message first. A reservation with no message the guest saw has no
 * conversation yet.
 */
export function conversations(messages: readonly MessageRow[], cases: readonly CaseRow[]): Conversation[] {
  const threads = new Map<string, MessageRow[]>()
  for (const m of messages) {
    if (!seenByGuest(m)) continue
    const thread = threads.get(m.reservation_resource_id)
    if (thread) thread.push(m)
    else threads.set(m.reservation_resource_id, [m])
  }
  const casesOf = new Map<string, CaseRow[]>()
  for (const c of cases) {
    if (!c.reservation_resource_id) continue
    casesOf.set(c.reservation_resource_id, [...(casesOf.get(c.reservation_resource_id) ?? []), c])
  }

  /** A message of only photos, as one line. */
  const photoLine = (n: number) => (n === 0 ? '' : n === 1 ? 'Sent a photo' : `Sent ${n} photos`)

  const list = [...threads].map(([reservationId, thread]): Conversation => {
    const sorted = thread.map((m) => ({ m, at: m.created_at })).sort(newestFirst).map(({ m }) => m)
    const last = sorted[0]!
    const fromGuest = sorted.filter((m) => m.author_kind === 'guest')
    const open = caseToOpen(casesOf.get(reservationId) ?? [])
    return {
      reservationId,
      caseId: open?.id ?? null,
      needsYou: open?.status === 'needs_you',
      owner: open?.taken_over_by_id && open.status !== 'resolved' ? { kind: 'colleague', personId: open.taken_over_by_id } : { kind: 'agent' },
      last: { body: last.body || photoLine(last.photo_paths?.length ?? 0), at: last.created_at, from: last.author_kind },
      channel: CHANNEL[(fromGuest[0] ?? last).channel],
      language: guessLanguage(fromGuest.map((m) => m.body)),
    }
  })
  return list.sort(
    (a, b) => Number(b.needsYou) - Number(a.needsYou) || newestFirst(a.last, b.last) || a.reservationId.localeCompare(b.reservationId),
  )
}

/** Whether a message came in or went out in the last hour. */
export function isLive(c: Pick<Conversation, 'last'>, now: Date): boolean {
  return now.getTime() - new Date(c.last.at).getTime() < LIVE_FOR
}

/** The conversations a filter shows, in the same order. */
export function filterConversations(list: readonly Conversation[], filter: ConversationFilter, me: string): Conversation[] {
  switch (filter) {
    case 'needs':
      return list.filter((c) => c.needsYou)
    case 'mine':
      return list.filter((c) => c.owner.kind === 'colleague' && c.owner.personId === me)
    case 'agent':
      return list.filter((c) => c.owner.kind === 'agent' && !c.needsYou)
    case 'all':
      return [...list]
  }
}

/** How many conversations each filter shows, and how many are live (the sidebar's number). */
export function conversationCounts(list: readonly Conversation[], me: string, now: Date): Record<ConversationFilter | 'live', number> {
  return {
    needs: filterConversations(list, 'needs', me).length,
    all: list.length,
    mine: filterConversations(list, 'mine', me).length,
    agent: filterConversations(list, 'agent', me).length,
    live: list.filter((c) => isLive(c, now)).length,
  }
}

export type Language = 'EN' | 'DE' | 'FR' | 'IT' | 'ES' | 'PL' | 'NL' | 'PT'

/** Short, common words that give a language away. Words shared by two languages are left out. */
const WORDS: Record<Language, string[]> = {
  EN: ['the', 'is', 'and', 'it', 'we', 'you', 'not', 'please', 'with', 'have', 'there', 'thanks', 'thank', 'what', 'my', 'our', 'can', 'any', 'hello', 'hi'],
  DE: ['der', 'die', 'das', 'und', 'ist', 'nicht', 'ich', 'wir', 'bitte', 'danke', 'hallo', 'keine', 'kein', 'mit', 'es', 'geht', 'wohnung', 'heizung'],
  FR: ['le', 'la', 'les', 'et', 'est', 'pas', 'je', 'nous', 'vous', 'bonjour', 'merci', 'avec', 'il', 'une', 'du', 'chauffage', "n'est", 'pour'],
  IT: ['il', 'lo', 'gli', 'è', 'non', 'che', 'ciao', 'grazie', 'sono', 'abbiamo', 'riscaldamento', 'della', 'per', 'buongiorno', 'funziona'],
  ES: ['el', 'los', 'las', 'y', 'es', 'no', 'que', 'hola', 'gracias', 'tenemos', 'calefacción', 'por', 'favor', 'muy', 'está'],
  PL: ['nie', 'jest', 'się', 'i', 'w', 'na', 'dzień', 'dobry', 'dziękuję', 'mamy', 'ogrzewanie', 'proszę', 'czy', 'działa'],
  NL: ['de', 'het', 'een', 'en', 'niet', 'ik', 'wij', 'we', 'hallo', 'dank', 'bedankt', 'verwarming', 'werkt', 'graag'],
  PT: ['o', 'os', 'não', 'é', 'obrigado', 'obrigada', 'olá', 'temos', 'aquecimento', 'por', 'favor', 'funciona', 'está'],
}

const SCORES = Object.entries(WORDS).map(([language, words]) => [language as Language, new Set(words)] as const)

/**
 * The guest's language from what they wrote: the language whose common words
 * appear most often. Null with fewer than two hits or a tie, so a guest who
 * only wrote "ok" is not labelled wrongly.
 */
export function guessLanguage(texts: readonly string[]): Language | null {
  const words = texts.join(' ').toLowerCase().match(/[\p{L}']+/gu) ?? []
  const scored = SCORES.map(([language, set]) => ({ language, hits: words.filter((w) => set.has(w)).length })).sort((a, b) => b.hits - a.hits)
  const [best, second] = scored
  if (!best || best.hits < 2 || best.hits === second?.hits) return null
  return best.language
}
