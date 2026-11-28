// When to offer "Talk to a person": hidden while the agent is getting
// somewhere, shown once the conversation is not going well. Pure: no React.
// The screen keeps it shown once it appeared (design README, "Guest voice").
import type { EventRow, MessageRow } from './chat.ts'

/**
 * Why a person is offered.
 * asked: the guest asked for one. upset: the guest sounds upset. action_failed: something the agent tried failed twice.
 * not_understood: the agent said twice it did not understand. agent_repeats: the agent said the same thing twice.
 * guest_repeats: the guest said the same thing twice. no_progress: three guest turns and nothing moved.
 */
export type PersonReason = 'asked' | 'upset' | 'action_failed' | 'not_understood' | 'agent_repeats' | 'guest_repeats' | 'no_progress'

export type EscalationEvent = Pick<EventRow, 'guest_line' | 'occurred_at' | 'visibility'> & { kind: string }

/** Guest turns without anything moving before a person is offered. */
export const TURNS_WITHOUT_PROGRESS = 3

const ASKS_FOR_PERSON =
  /\b(a person|a human|real person|someone real|real someone|somebody real|talk to (someone|somebody|a colleague|staff)|speak to (someone|somebody|a colleague|staff)|human being|mensch|mitarbeiter\p{L}*|jemand(en)? (sprechen|anrufen)|una persona|un humano|alguien real|une personne|un humain|quelqu.un|persona reale|operatore)\b/iu
const UPSET =
  /\b(ridiculous|unacceptable|angry|furious|terrible|useless|worst|frustrat\p{L}*|annoy\p{L}*|disgust\p{L}*|fed up|lächerlich|unmöglich|inakzeptabel|wütend|sauer|frechheit|inaceptable|furioso|enfadad[oa]|inadmissible|inacceptable|énervé|nul)\b/iu
const NOT_UNDERSTOOD =
  /\b(didn.?t (quite )?(understand|catch|get)|don.?t (quite )?understand|not sure (i|what you)|could you (please )?(repeat|rephrase|say that again)|nicht verstanden|no (he )?entendido|pas compris|non ho capito)\b/iu

const normal = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()

/** Shouted: at least 8 letters and nearly all capitals, or several exclamation marks. */
const shouts = (text: string) => {
  const letters = text.replace(/[^\p{L}]/gu, '')
  const capitals = letters.replace(/[^\p{Lu}]/gu, '')
  return /!{2,}/.test(text) || (letters.length >= 8 && capitals.length / letters.length > 0.7)
}

/** The same text said twice. Short answers ("yes", "ok") repeat naturally and do not count. */
const saidTwice = (texts: string[], minWords: number) => {
  const seen = new Set<string>()
  for (const text of texts.map(normal)) {
    if (text.split(' ').length < minWords) continue
    if (seen.has(text)) return true
    seen.add(text)
  }
  return false
}

/** A guest-visible event that says something failed or was refused. */
const failed = (e: EscalationEvent) => /_(refused|failed)$/.test(e.kind)

/**
 * Whether to offer a person in this conversation, and why; null while it is going fine.
 * `since`: where the conversation starts (e.g. when the call opened); earlier messages do not count.
 * Once a colleague writes in it, a person is there already: nothing is offered.
 */
export function suggestPerson(messages: readonly MessageRow[], events: readonly EscalationEvent[], since?: string): PersonReason | null {
  const from = since ? Date.parse(since) : -Infinity
  const inWindow = (at: string) => Date.parse(at) >= from
  const said = messages.filter((m) => m.visibility === 'guest' && inWindow(m.created_at))
  const happened = events.filter((e) => e.visibility === 'guest' && inWindow(e.occurred_at))
  if (said.some((m) => m.author_kind === 'colleague')) return null

  const guest = said.filter((m) => m.author_kind === 'guest').map((m) => m.body)
  const agent = said.filter((m) => m.author_kind === 'agent').map((m) => m.body)

  if (guest.some((t) => ASKS_FOR_PERSON.test(t))) return 'asked'
  if (guest.some((t) => UPSET.test(t) || shouts(t))) return 'upset'
  if (happened.filter(failed).length >= 2) return 'action_failed'
  if (agent.filter((t) => NOT_UNDERSTOOD.test(t)).length >= 2) return 'not_understood'
  if (saidTwice(agent, 3)) return 'agent_repeats'
  if (saidTwice(guest, 3)) return 'guest_repeats'

  // Something moved: the last guest-visible line that is not a failure (a job opened, a door opened, a booking).
  const moved = happened.filter((e) => e.guest_line && !failed(e)).reduce((latest, e) => Math.max(latest, Date.parse(e.occurred_at)), -Infinity)
  const turnsSince = said.filter((m) => m.author_kind === 'guest' && Date.parse(m.created_at) > moved).length
  return turnsSince >= TURNS_WITHOUT_PROGRESS ? 'no_progress' : null
}
